"""
Workspace management: list, create, view, update, transfer ownership,
delete (soft) and restore workspaces.

Access is always decided by membership (app.core.workspace_access),
never by workspaces.owner_id.
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.workspace_access import get_membership, require_workspace_member
from app.database import SessionLocal
from app.models.organization import Organization, OrganizationMember
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_invitation import WorkspaceInvitation
from app.models.workspace_member import WorkspaceMember
from app.schemas.workspace import (
    DeleteWorkspaceRequest,
    TransferOwnershipRequest,
    WorkspaceCreate,
    WorkspaceUpdate,
)
from app.services.audit_service import create_audit_log
from app.services.auth_service import verify_password

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/workspaces")

MAX_OWNED_WORKSPACES = 20
RESTORE_WINDOW_DAYS = 30


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _client_ip(http_request: Request) -> str | None:
    return http_request.client.host if http_request.client else None


def _owned_active_count(db: Session, user_id: UUID) -> int:
    """Workspaces the user owns that are not deleted."""
    return (
        db.query(func.count(WorkspaceMember.id))
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .filter(
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.role == "owner",
            Workspace.deleted_at.is_(None),
        )
        .scalar()
        or 0
    )


def _require_password(db: Session, user_id: UUID, password: str) -> User:
    """Re-check the password before a destructive or ownership action."""
    user = db.get(User, user_id)

    if user is None or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=400, detail="Password is incorrect.")

    return user


def _member_count(db: Session, workspace_id: UUID) -> int:
    return (
        db.query(func.count(WorkspaceMember.id))
        .filter(WorkspaceMember.workspace_id == workspace_id)
        .scalar()
        or 0
    )


def _workspace_payload(
    workspace: Workspace,
    role: str,
    member_count: int,
    organization_name: str | None = None,
    via_organization: bool = False,
) -> dict[str, Any]:
    return {
        "id": str(workspace.id),
        "name": workspace.name,
        "description": workspace.description,
        "role": role,
        "member_count": member_count,
        "organization_id": str(workspace.organization_id) if workspace.organization_id else None,
        "organization_name": organization_name,
        # True when access comes from being an organization owner/admin.
        "via_organization": via_organization,
        "created_at": workspace.created_at.isoformat() if workspace.created_at else None,
        "updated_at": workspace.updated_at.isoformat() if workspace.updated_at else None,
    }


@router.get("")
def list_my_workspaces(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Every workspace the user can access: direct memberships, plus every
    workspace of organizations where the user is an owner or admin.
    Owned workspaces first.
    """
    user_id = current_user.id

    member_counts = (
        db.query(
            WorkspaceMember.workspace_id.label("workspace_id"),
            func.count(WorkspaceMember.id).label("member_count"),
        )
        .group_by(WorkspaceMember.workspace_id)
        .subquery()
    )

    direct_rows = (
        db.query(Workspace, WorkspaceMember.role, member_counts.c.member_count, Organization.name)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .join(member_counts, member_counts.c.workspace_id == Workspace.id)
        .outerjoin(Organization, Organization.id == Workspace.organization_id)
        .filter(
            WorkspaceMember.user_id == user_id,
            Workspace.deleted_at.is_(None),
        )
        .order_by(Workspace.created_at.asc())
        .all()
    )

    workspaces = [
        _workspace_payload(workspace, role, count, org_name)
        for workspace, role, count, org_name in direct_rows
    ]
    seen = {workspace.id for workspace, _, _, _ in direct_rows}

    # Organization owners/admins also see every workspace of their organizations.
    org_rows = (
        db.query(Workspace, member_counts.c.member_count, Organization.name)
        .join(Organization, Organization.id == Workspace.organization_id)
        .join(OrganizationMember, OrganizationMember.organization_id == Organization.id)
        .outerjoin(member_counts, member_counts.c.workspace_id == Workspace.id)
        .filter(
            OrganizationMember.user_id == user_id,
            OrganizationMember.role.in_(("owner", "admin")),
            Workspace.deleted_at.is_(None),
        )
        .order_by(Workspace.created_at.asc())
        .all()
    )

    by_id = {item["id"]: item for item in workspaces}

    for workspace, count, org_name in org_rows:
        if workspace.id in seen:
            # Upgrade a lower direct role (viewer/editor) to admin.
            item = by_id[str(workspace.id)]
            if item["role"] in ("viewer", "editor"):
                item["role"] = "admin"
                item["via_organization"] = True
            continue
        seen.add(workspace.id)
        workspaces.append(
            _workspace_payload(workspace, "admin", count or 0, org_name, via_organization=True)
        )

    # Owned workspaces first, then the rest in creation order.
    workspaces.sort(key=lambda item: item["role"] != "owner")

    return {"success": True, "data": {"workspaces": workspaces}}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_workspace(
    request: WorkspaceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a workspace. The creator becomes its owner."""
    user_id = current_user.id

    owned = _owned_active_count(db, user_id)

    if owned >= MAX_OWNED_WORKSPACES:
        raise HTTPException(
            status_code=400,
            detail=f"You can own at most {MAX_OWNED_WORKSPACES} workspaces.",
        )

    try:
        workspace = Workspace(
            name=request.name,
            description=request.description,
            owner_id=user_id,
        )
        db.add(workspace)
        db.flush()

        db.add(
            WorkspaceMember(
                workspace_id=workspace.id,
                user_id=user_id,
                role="owner",
            )
        )

        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.created",
            resource_type="workspace",
            resource_id=workspace.id,
            details={"workspace_id": str(workspace.id)},
        )

        db.commit()
        db.refresh(workspace)

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Workspace creation failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not create the workspace. Please try again.",
        )

    return {
        "success": True,
        "message": "Workspace created.",
        "data": {"workspace": _workspace_payload(workspace, "owner", 1)},
    }


@router.get("/deleted")
def list_deleted_workspaces(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Workspaces this user owns that were deleted and can still be restored."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=RESTORE_WINDOW_DAYS)

    rows = (
        db.query(Workspace)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .filter(
            WorkspaceMember.user_id == current_user.id,
            WorkspaceMember.role == "owner",
            Workspace.deleted_at.is_not(None),
            Workspace.deleted_at > cutoff,
        )
        .order_by(Workspace.deleted_at.desc())
        .all()
    )

    return {
        "success": True,
        "data": {
            "workspaces": [
                {
                    "id": str(w.id),
                    "name": w.name,
                    "deleted_at": w.deleted_at.isoformat(),
                    "restore_until": (
                        w.deleted_at + timedelta(days=RESTORE_WINDOW_DAYS)
                    ).isoformat(),
                }
                for w in rows
            ]
        },
    }


@router.get("/{workspace_id}")
def get_workspace(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Workspace details for any member."""
    access = require_workspace_member(db, workspace_id, current_user.id)
    workspace = db.get(Workspace, workspace_id)
    organization = (
        db.get(Organization, workspace.organization_id)
        if workspace.organization_id
        else None
    )

    return {
        "success": True,
        "data": {
            "workspace": _workspace_payload(
                workspace,
                access.role,
                _member_count(db, workspace_id),
                organization.name if organization else None,
                access.via_organization,
            )
        },
    }


@router.patch("/{workspace_id}")
def update_workspace(
    workspace_id: UUID,
    request: WorkspaceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Rename a workspace or change its description (admins and owners)."""
    user_id = current_user.id
    membership = require_workspace_member(
        db, workspace_id, user_id, minimum_role="admin"
    )
    role = membership.role

    workspace = db.get(Workspace, workspace_id)
    changed_fields: list[str] = []

    if "name" in request.model_fields_set:
        if request.name is None:
            raise HTTPException(status_code=400, detail="Workspace name cannot be empty.")
        if request.name != workspace.name:
            workspace.name = request.name
            changed_fields.append("name")

    if "description" in request.model_fields_set:
        if request.description != workspace.description:
            workspace.description = request.description
            changed_fields.append("description")

    if not changed_fields:
        return {
            "success": True,
            "message": "Nothing to update.",
            "data": {
                "workspace": _workspace_payload(
                    workspace, role, _member_count(db, workspace_id)
                )
            },
        }

    try:
        # Field names only: the audit log never stores the old or new text.
        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.updated",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "changed_fields": changed_fields,
            },
        )

        db.commit()
        db.refresh(workspace)

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Workspace update failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not update the workspace. Please try again.",
        )

    return {
        "success": True,
        "message": "Workspace updated.",
        "data": {
            "workspace": _workspace_payload(
                workspace, role, _member_count(db, workspace_id)
            )
        },
    }


@router.post("/{workspace_id}/transfer-ownership")
def transfer_ownership(
    workspace_id: UUID,
    request: TransferOwnershipRequest,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Make another member the owner. Owner only, password required.
    The previous owner stays in the workspace as an admin.
    """
    user_id = current_user.id
    require_workspace_member(db, workspace_id, user_id, minimum_role="owner")

    if request.new_owner_id == user_id:
        raise HTTPException(status_code=400, detail="You are already the owner.")

    _require_password(db, user_id, request.password)

    new_owner = get_membership(db, workspace_id, request.new_owner_id)

    if new_owner is None:
        raise HTTPException(
            status_code=404,
            detail="The new owner must already be a member of this workspace.",
        )

    previous_role = new_owner.role

    try:
        # Lock both memberships so two transfers cannot interleave.
        memberships = (
            db.query(WorkspaceMember)
            .filter(
                WorkspaceMember.workspace_id == workspace_id,
                WorkspaceMember.user_id.in_([user_id, request.new_owner_id]),
            )
            .with_for_update()
            .all()
        )
        by_user = {m.user_id: m for m in memberships}

        # Demote first: the database allows only one owner at a time.
        by_user[user_id].role = "admin"
        db.flush()

        by_user[request.new_owner_id].role = "owner"

        workspace = db.get(Workspace, workspace_id)
        workspace.owner_id = request.new_owner_id

        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.ownership_transferred",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "new_owner_id": str(request.new_owner_id),
                "new_owner_previous_role": previous_role,
                "previous_owner_new_role": "admin",
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Ownership transfer failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not transfer ownership. Please try again.",
        )

    return {
        "success": True,
        "message": "Ownership transferred. You are now an admin of this workspace.",
    }


@router.post("/{workspace_id}/delete")
def delete_workspace(
    workspace_id: UUID,
    request: DeleteWorkspaceRequest,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Soft-delete a workspace (owner only, name + password confirmation).

    The workspace disappears for every member at once. Documents and
    files are kept, and the owner can restore it for 30 days.
    """
    user_id = current_user.id
    require_workspace_member(db, workspace_id, user_id, minimum_role="owner")

    workspace = db.get(Workspace, workspace_id)

    if request.confirm_name.strip() != workspace.name:
        raise HTTPException(
            status_code=400,
            detail="The workspace name you typed does not match.",
        )

    _require_password(db, user_id, request.password)

    if _owned_active_count(db, user_id) <= 1:
        raise HTTPException(
            status_code=400,
            detail="You cannot delete your only workspace. Create another one first.",
        )

    now = datetime.now(timezone.utc)
    workspace_name = workspace.name

    try:
        workspace.deleted_at = now
        workspace.deleted_by_id = user_id

        # Pending invitations to a deleted workspace must stop working.
        db.execute(
            update(WorkspaceInvitation)
            .where(
                WorkspaceInvitation.workspace_id == workspace_id,
                WorkspaceInvitation.accepted_at.is_(None),
                WorkspaceInvitation.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )

        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.deleted",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "restore_until": (now + timedelta(days=RESTORE_WINDOW_DAYS)).isoformat(),
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Workspace deletion failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not delete the workspace. Please try again.",
        )

    return {
        "success": True,
        "message": (
            f"{workspace_name} was deleted. You can restore it for "
            f"{RESTORE_WINDOW_DAYS} days."
        ),
    }


@router.post("/{workspace_id}/restore")
def restore_workspace(
    workspace_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Restore a deleted workspace (its owner, within 30 days)."""
    user_id = current_user.id
    cutoff = datetime.now(timezone.utc) - timedelta(days=RESTORE_WINDOW_DAYS)

    # get_membership() hides deleted workspaces, so check ownership directly.
    workspace = (
        db.query(Workspace)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .filter(
            Workspace.id == workspace_id,
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.role == "owner",
            Workspace.deleted_at.is_not(None),
            Workspace.deleted_at > cutoff,
        )
        .with_for_update(of=Workspace)
        .first()
    )

    if workspace is None:
        raise HTTPException(status_code=404, detail="Deleted workspace not found.")

    if _owned_active_count(db, user_id) >= MAX_OWNED_WORKSPACES:
        raise HTTPException(
            status_code=400,
            detail=f"You can own at most {MAX_OWNED_WORKSPACES} workspaces.",
        )

    workspace_name = workspace.name

    try:
        workspace.deleted_at = None
        workspace.deleted_by_id = None

        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.restored",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Workspace restore failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not restore the workspace. Please try again.",
        )

    return {"success": True, "message": f"{workspace_name} has been restored."}