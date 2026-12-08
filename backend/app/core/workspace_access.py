"""
Workspace authorization: the single place that decides whether a user
may act in a workspace.

Every route that touches workspace data must go through
require_workspace_member(). Never check workspaces.owner_id directly.

Module 3 (RBAC) will replace ROLE_RANK with configurable permissions;
routes keep calling the same function.
"""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import case
from sqlalchemy.orm import Session

from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember

# Higher number = more privileges.
ROLE_RANK = {
    "viewer": 1,
    "editor": 2,
    "admin": 3,
    "owner": 4,
}

WORKSPACE_NOT_FOUND = "Workspace not found."
INSUFFICIENT_ROLE = "You do not have permission to do this in this workspace."


def get_membership(
    db: Session,
    workspace_id: UUID,
    user_id: UUID,
) -> WorkspaceMember | None:
    """The user's membership in an existing, non-deleted workspace, or None."""
    return (
        db.query(WorkspaceMember)
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .filter(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == user_id,
            # A deleted workspace behaves as if it does not exist.
            Workspace.deleted_at.is_(None),
        )
        .first()
    )


def require_workspace_member(
    db: Session,
    workspace_id: UUID,
    user_id: UUID,
    minimum_role: str = "viewer",
) -> WorkspaceMember:
    """
    Allow the request only if the user belongs to the workspace with at
    least `minimum_role`.

    - Not a member (or no such workspace): 404, so outsiders cannot even
      confirm that a workspace exists.
    - Member with too low a role: 403.
    """
    if minimum_role not in ROLE_RANK:
        raise ValueError(f"Unknown workspace role: {minimum_role}")

    membership = get_membership(db, workspace_id, user_id)

    if membership is None:
        raise HTTPException(status_code=404, detail=WORKSPACE_NOT_FOUND)

    if ROLE_RANK.get(membership.role, 0) < ROLE_RANK[minimum_role]:
        raise HTTPException(status_code=403, detail=INSUFFICIENT_ROLE)

    return membership


def get_default_workspace_id(db: Session, user_id: UUID) -> UUID | None:
    """
    The workspace to use when a request does not name one: the user's
    oldest owned workspace, otherwise their oldest membership.
    """
    owner_first = case((WorkspaceMember.role == "owner", 0), else_=1)

    membership = (
        db.query(WorkspaceMember)
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .filter(
            WorkspaceMember.user_id == user_id,
            Workspace.deleted_at.is_(None),
        )
        .order_by(owner_first, WorkspaceMember.created_at.asc())
        .first()
    )

    return membership.workspace_id if membership else None