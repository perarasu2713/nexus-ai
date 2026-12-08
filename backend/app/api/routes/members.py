"""
Workspace members: list, change role, remove, leave.

Rules (all enforced here, never only in the frontend):
- Every member can see the member list.
- Admins and owners can change roles and remove members.
- The owner's role cannot be changed here (ownership transfer is separate),
  and the owner cannot be removed or leave.
- Nobody changes their own role.
- Only the owner can grant the admin role or change/remove an admin.
"""

import logging
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.workspace_access import get_membership, require_workspace_member
from app.database import SessionLocal
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.services.audit_service import create_audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/workspaces/{workspace_id}")


class MemberRoleUpdate(BaseModel):
    role: Literal["admin", "editor", "viewer"]


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _client_ip(http_request: Request) -> str | None:
    return http_request.client.host if http_request.client else None


def _target_membership(db: Session, workspace_id: UUID, user_id: UUID) -> WorkspaceMember:
    membership = get_membership(db, workspace_id, user_id)
    if membership is None:
        raise HTTPException(status_code=404, detail="Member not found.")
    return membership


def _check_can_manage(actor_role: str, target_role: str) -> None:
    """Raise 403 unless the actor may change or remove the target."""
    if target_role == "owner":
        raise HTTPException(
            status_code=403,
            detail="The workspace owner cannot be changed or removed. Transfer ownership first.",
        )
    if target_role == "admin" and actor_role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Only the workspace owner can change or remove an admin.",
        )


@router.get("/members")
def list_members(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Everyone in the workspace, owner first."""
    me = require_workspace_member(db, workspace_id, current_user.id)

    rows = (
        db.query(WorkspaceMember, User)
        .join(User, User.id == WorkspaceMember.user_id)
        .filter(WorkspaceMember.workspace_id == workspace_id)
        .order_by(WorkspaceMember.created_at.asc())
        .all()
    )

    rank = {"owner": 0, "admin": 1, "editor": 2, "viewer": 3}
    members: list[dict[str, Any]] = [
        {
            "user_id": str(user.id),
            "full_name": user.full_name,
            "email": user.email,
            "role": membership.role,
            "joined_at": membership.created_at.isoformat() if membership.created_at else None,
            "is_me": user.id == current_user.id,
        }
        for membership, user in rows
    ]
    members.sort(key=lambda m: rank.get(m["role"], 9))

    return {
        "success": True,
        "data": {"members": members, "my_role": me.role},
    }


@router.patch("/members/{user_id}")
def change_member_role(
    workspace_id: UUID,
    user_id: UUID,
    request: MemberRoleUpdate,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Change another member's role (admins and owners)."""
    actor_id = current_user.id
    actor = require_workspace_member(db, workspace_id, actor_id, minimum_role="admin")

    if user_id == actor_id:
        raise HTTPException(status_code=400, detail="You cannot change your own role.")

    target = _target_membership(db, workspace_id, user_id)
    _check_can_manage(actor.role, target.role)

    if request.role == "admin" and actor.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Only the workspace owner can make someone an admin.",
        )

    old_role = target.role

    if old_role == request.role:
        return {"success": True, "message": "Role unchanged.", "data": {"role": old_role}}

    try:
        target.role = request.role

        create_audit_log(
            db=db,
            user_id=actor_id,
            action="workspace.member_role_changed",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "target_user_id": str(user_id),
                "old_role": old_role,
                "new_role": request.role,
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Changing a member role failed.")
        raise HTTPException(status_code=500, detail="Could not change the role. Please try again.")

    return {
        "success": True,
        "message": f"Role changed to {request.role}.",
        "data": {"role": request.role},
    }


@router.delete("/members/{user_id}")
def remove_member(
    workspace_id: UUID,
    user_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove another member from the workspace (admins and owners)."""
    actor_id = current_user.id
    actor = require_workspace_member(db, workspace_id, actor_id, minimum_role="admin")

    if user_id == actor_id:
        raise HTTPException(status_code=400, detail="Use 'Leave workspace' to remove yourself.")

    target = _target_membership(db, workspace_id, user_id)
    _check_can_manage(actor.role, target.role)

    removed_role = target.role

    try:
        db.delete(target)

        create_audit_log(
            db=db,
            user_id=actor_id,
            action="workspace.member_removed",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "target_user_id": str(user_id),
                "role": removed_role,
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Removing a member failed.")
        raise HTTPException(status_code=500, detail="Could not remove the member. Please try again.")

    return {"success": True, "message": "Member removed."}


@router.post("/leave")
def leave_workspace(
    workspace_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Leave a workspace. The owner must transfer ownership first."""
    user_id = current_user.id
    require_workspace_member(db, workspace_id, user_id)

    # Only a DIRECT membership can be left (organization admins have no
    # membership row to remove).
    membership = get_membership(db, workspace_id, user_id)

    if membership is None:
        raise HTTPException(
            status_code=400,
            detail="You are not a direct member of this workspace.",
        )

    if membership.role == "owner":
        raise HTTPException(
            status_code=400,
            detail="The owner cannot leave. Transfer ownership to another member first.",
        )

    role = membership.role

    try:
        db.delete(membership)

        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.member_left",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "role": role,
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Leaving a workspace failed.")
        raise HTTPException(status_code=500, detail="Could not leave the workspace. Please try again.")

    return {"success": True, "message": "You have left the workspace."}