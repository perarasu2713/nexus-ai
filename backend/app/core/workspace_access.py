"""
Workspace and organization authorization: the single place that decides
whether a user may act in a workspace or an organization.

Every route that touches workspace data must go through
require_workspace_member(). Never check workspaces.owner_id directly.

Access to a workspace comes from either:
- a direct workspace membership (owner / admin / editor / viewer), or
- being an owner or admin of the organization that owns the workspace,
  which gives "admin" access to every workspace of that organization.
The higher of the two applies.

Module 3 (RBAC) will replace the rank tables with configurable
permissions; routes keep calling the same functions.
"""

from dataclasses import dataclass
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import case
from sqlalchemy.orm import Session

from app.models.organization import Organization, OrganizationMember
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember

# Higher number = more privileges.
ROLE_RANK = {
    "viewer": 1,
    "editor": 2,
    "admin": 3,
    "owner": 4,
}

ORG_ROLE_RANK = {
    "member": 1,
    "admin": 2,
    "owner": 3,
}

# Organization roles that grant access to all of the organization's workspaces,
# and the workspace role they act as.
ORG_ROLES_WITH_WORKSPACE_ACCESS = ("owner", "admin")
ORG_ADMIN_WORKSPACE_ROLE = "admin"

WORKSPACE_NOT_FOUND = "Workspace not found."
ORGANIZATION_NOT_FOUND = "Organization not found."
INSUFFICIENT_ROLE = "You do not have permission to do this in this workspace."
INSUFFICIENT_ORG_ROLE = "You do not have permission to do this in this organization."


@dataclass
class WorkspaceAccess:
    """The effective access a user has to a workspace."""

    workspace_id: UUID
    user_id: UUID
    role: str
    # The direct membership row, or None when access comes only from the
    # organization. Never delete or edit this through WorkspaceAccess.
    membership: WorkspaceMember | None
    via_organization: bool


# ---------------------------------------------------------------------------
# Workspaces
# ---------------------------------------------------------------------------

def get_membership(
    db: Session,
    workspace_id: UUID,
    user_id: UUID,
) -> WorkspaceMember | None:
    """The user's DIRECT membership in an existing, non-deleted workspace."""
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


def _org_role_for_workspace(db: Session, workspace_id: UUID, user_id: UUID) -> str | None:
    """The user's role in the organization owning this workspace, if any."""
    row = (
        db.query(OrganizationMember.role)
        .join(Workspace, Workspace.organization_id == OrganizationMember.organization_id)
        .filter(
            Workspace.id == workspace_id,
            Workspace.deleted_at.is_(None),
            OrganizationMember.user_id == user_id,
        )
        .first()
    )
    return row[0] if row else None


def get_workspace_access(
    db: Session,
    workspace_id: UUID,
    user_id: UUID,
) -> WorkspaceAccess | None:
    """Effective access (direct membership or organization admin), or None."""
    membership = get_membership(db, workspace_id, user_id)
    direct_rank = ROLE_RANK.get(membership.role, 0) if membership else 0

    org_role = _org_role_for_workspace(db, workspace_id, user_id)
    via_org = org_role in ORG_ROLES_WITH_WORKSPACE_ACCESS
    org_rank = ROLE_RANK[ORG_ADMIN_WORKSPACE_ROLE] if via_org else 0

    if direct_rank == 0 and org_rank == 0:
        return None

    if direct_rank >= org_rank:
        return WorkspaceAccess(workspace_id, user_id, membership.role, membership, False)

    return WorkspaceAccess(
        workspace_id, user_id, ORG_ADMIN_WORKSPACE_ROLE, membership, True
    )


def require_workspace_member(
    db: Session,
    workspace_id: UUID,
    user_id: UUID,
    minimum_role: str = "viewer",
) -> WorkspaceAccess:
    """
    Allow the request only if the user has at least `minimum_role` in the
    workspace (directly, or as an owner/admin of its organization).

    - No access (or no such workspace): 404, so outsiders cannot even
      confirm that a workspace exists.
    - Access with too low a role: 403.
    """
    if minimum_role not in ROLE_RANK:
        raise ValueError(f"Unknown workspace role: {minimum_role}")

    access = get_workspace_access(db, workspace_id, user_id)

    if access is None:
        raise HTTPException(status_code=404, detail=WORKSPACE_NOT_FOUND)

    if ROLE_RANK.get(access.role, 0) < ROLE_RANK[minimum_role]:
        raise HTTPException(status_code=403, detail=INSUFFICIENT_ROLE)

    return access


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


# ---------------------------------------------------------------------------
# Organizations
# ---------------------------------------------------------------------------

def get_org_membership(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> OrganizationMember | None:
    return (
        db.query(OrganizationMember)
        .join(Organization, Organization.id == OrganizationMember.organization_id)
        .filter(
            OrganizationMember.organization_id == organization_id,
            OrganizationMember.user_id == user_id,
        )
        .first()
    )


def require_org_member(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    minimum_role: str = "member",
) -> OrganizationMember:
    """Same rules as workspaces: 404 for outsiders, 403 for too low a role."""
    if minimum_role not in ORG_ROLE_RANK:
        raise ValueError(f"Unknown organization role: {minimum_role}")

    membership = get_org_membership(db, organization_id, user_id)

    if membership is None:
        raise HTTPException(status_code=404, detail=ORGANIZATION_NOT_FOUND)

    if ORG_ROLE_RANK.get(membership.role, 0) < ORG_ROLE_RANK[minimum_role]:
        raise HTTPException(status_code=403, detail=INSUFFICIENT_ORG_ROLE)

    return membership