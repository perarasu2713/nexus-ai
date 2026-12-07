"""
Workspace management: list, create, view and update workspaces.

Access is always decided by membership (app.core.workspace_access),
never by workspaces.owner_id.
"""

import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member
from app.database import SessionLocal
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.workspace import WorkspaceCreate, WorkspaceUpdate
from app.services.audit_service import create_audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/workspaces")

MAX_OWNED_WORKSPACES = 20


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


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
) -> dict[str, Any]:
    return {
        "id": str(workspace.id),
        "name": workspace.name,
        "description": workspace.description,
        "role": role,
        "member_count": member_count,
        "created_at": workspace.created_at.isoformat() if workspace.created_at else None,
        "updated_at": workspace.updated_at.isoformat() if workspace.updated_at else None,
    }


@router.get("")
def list_my_workspaces(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Every workspace the user is a member of, owned ones first."""
    member_counts = (
        db.query(
            WorkspaceMember.workspace_id.label("workspace_id"),
            func.count(WorkspaceMember.id).label("member_count"),
        )
        .group_by(WorkspaceMember.workspace_id)
        .subquery()
    )

    rows = (
        db.query(Workspace, WorkspaceMember.role, member_counts.c.member_count)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .join(member_counts, member_counts.c.workspace_id == Workspace.id)
        .filter(WorkspaceMember.user_id == current_user.id)
        .order_by(Workspace.created_at.asc())
        .all()
    )

    workspaces = [
        _workspace_payload(workspace, role, count)
        for workspace, role, count in rows
    ]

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

    owned = (
        db.query(func.count(WorkspaceMember.id))
        .filter(
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.role == "owner",
        )
        .scalar()
        or 0
    )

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


@router.get("/{workspace_id}")
def get_workspace(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Workspace details for any member."""
    membership = require_workspace_member(db, workspace_id, current_user.id)
    workspace = db.get(Workspace, workspace_id)

    return {
        "success": True,
        "data": {
            "workspace": _workspace_payload(
                workspace,
                membership.role,
                _member_count(db, workspace_id),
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