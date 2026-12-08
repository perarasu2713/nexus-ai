"""
Organizations: create, profile, members and organization workspaces.

Rules (enforced here, never only in the frontend):
- Creating an organization requires a verified email; the creator is owner.
- Any member can view the profile and member list.
- Admins and owners edit the profile, create organization workspaces,
  and remove members. Only the owner changes roles.
- The owner cannot be removed and cannot leave.
- Organization owners/admins get admin access to every workspace of the
  organization (see app.core.workspace_access).
- Removing someone from an organization also removes them from its
  workspaces, unless they own one (ownership must be transferred first).
"""

import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.workspace_access import (
    get_membership,
    require_org_member,
)
from app.database import SessionLocal
from app.models.organization import Organization, OrganizationMember
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.organization import (
    OrganizationCreate,
    OrganizationUpdate,
    OrgMemberRoleUpdate,
    OrgWorkspaceCreate,
)
from app.services.audit_service import create_audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/organizations")

MAX_OWNED_ORGANIZATIONS = 5


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _client_ip(http_request: Request) -> str | None:
    return http_request.client.host if http_request.client else None


def _audit(
    db: Session,
    user_id: UUID,
    action: str,
    organization_id: UUID,
    http_request: Request,
    **details: Any,
) -> None:
    create_audit_log(
        db=db,
        user_id=user_id,
        action=action,
        resource_type="organization",
        resource_id=organization_id,
        details={
            "organization_id": str(organization_id),
            **{key: (str(value) if isinstance(value, UUID) else value) for key, value in details.items()},
            "ip_address": _client_ip(http_request),
        },
    )


def _commit(db: Session, failure_message: str) -> None:
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        logger.exception(failure_message)
        raise HTTPException(status_code=500, detail=f"{failure_message} Please try again.")


def _org_payload(org: Organization, role: str, member_count: int, workspace_count: int) -> dict[str, Any]:
    return {
        "id": str(org.id),
        "name": org.name,
        "description": org.description,
        "website": org.website,
        "logo_url": org.logo_url,
        "role": role,
        "member_count": member_count,
        "workspace_count": workspace_count,
        "created_at": org.created_at.isoformat() if org.created_at else None,
    }


def _counts(db: Session, organization_id: UUID) -> tuple[int, int]:
    members = (
        db.query(func.count(OrganizationMember.id))
        .filter(OrganizationMember.organization_id == organization_id)
        .scalar()
        or 0
    )
    workspaces = (
        db.query(func.count(Workspace.id))
        .filter(
            Workspace.organization_id == organization_id,
            Workspace.deleted_at.is_(None),
        )
        .scalar()
        or 0
    )
    return members, workspaces


def _remove_from_org_workspaces(db: Session, organization_id: UUID, user_id: UUID) -> int:
    """
    Remove a user's memberships in the organization's workspaces.
    Refuses (400) if the user owns any of them.
    """
    org_workspace_ids = [
        row[0]
        for row in db.query(Workspace.id).filter(Workspace.organization_id == organization_id).all()
    ]

    if not org_workspace_ids:
        return 0

    owned = (
        db.query(Workspace.name)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .filter(
            WorkspaceMember.workspace_id.in_(org_workspace_ids),
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.role == "owner",
        )
        .first()
    )

    if owned is not None:
        raise HTTPException(
            status_code=400,
            detail=(
                f"This person owns the workspace \"{owned[0]}\". "
                "Transfer its ownership first."
            ),
        )

    return (
        db.query(WorkspaceMember)
        .filter(
            WorkspaceMember.workspace_id.in_(org_workspace_ids),
            WorkspaceMember.user_id == user_id,
        )
        .delete(synchronize_session=False)
    )


# ---------------------------------------------------------------------------
# Organizations
# ---------------------------------------------------------------------------

@router.get("")
def list_my_organizations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        db.query(Organization, OrganizationMember.role)
        .join(OrganizationMember, OrganizationMember.organization_id == Organization.id)
        .filter(OrganizationMember.user_id == current_user.id)
        .order_by(Organization.created_at.asc())
        .all()
    )

    organizations = [
        _org_payload(org, role, *_counts(db, org.id))
        for org, role in rows
    ]

    return {"success": True, "data": {"organizations": organizations}}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_organization(
    request: OrganizationCreate,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create an organization. Requires a verified email; you become its owner."""
    user_id = current_user.id
    user = db.get(User, user_id)

    if user is None or user.email_verified_at is None:
        raise HTTPException(
            status_code=403,
            detail="Verify your email address before creating an organization.",
        )

    owned = (
        db.query(func.count(OrganizationMember.id))
        .filter(
            OrganizationMember.user_id == user_id,
            OrganizationMember.role == "owner",
        )
        .scalar()
        or 0
    )

    if owned >= MAX_OWNED_ORGANIZATIONS:
        raise HTTPException(
            status_code=400,
            detail=f"You can own at most {MAX_OWNED_ORGANIZATIONS} organizations.",
        )

    org = Organization(
        name=request.name,
        description=request.description,
        website=request.website,
        created_by_id=user_id,
    )
    db.add(org)
    db.flush()

    db.add(OrganizationMember(organization_id=org.id, user_id=user_id, role="owner"))
    _audit(db, user_id, "organization.created", org.id, http_request)

    _commit(db, "Could not create the organization.")
    db.refresh(org)

    return {
        "success": True,
        "message": "Organization created.",
        "data": {"organization": _org_payload(org, "owner", 1, 0)},
    }


@router.get("/{organization_id}")
def get_organization(
    organization_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Organization profile (any member)."""
    membership = require_org_member(db, organization_id, current_user.id)
    org = db.get(Organization, organization_id)

    return {
        "success": True,
        "data": {"organization": _org_payload(org, membership.role, *_counts(db, organization_id))},
    }


@router.patch("/{organization_id}")
def update_organization(
    organization_id: UUID,
    request: OrganizationUpdate,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Edit the profile (admins and owners)."""
    user_id = current_user.id
    membership = require_org_member(db, organization_id, user_id, minimum_role="admin")
    org = db.get(Organization, organization_id)

    changed: list[str] = []

    for field in ("name", "description", "website", "logo_url"):
        if field not in request.model_fields_set:
            continue
        value = getattr(request, field)
        if field == "name" and value is None:
            raise HTTPException(status_code=400, detail="Organization name cannot be empty.")
        if getattr(org, field) != value:
            setattr(org, field, value)
            changed.append(field)

    if changed:
        _audit(db, user_id, "organization.updated", organization_id, http_request, changed_fields=changed)
        _commit(db, "Could not update the organization.")
        db.refresh(org)

    return {
        "success": True,
        "message": "Organization updated." if changed else "Nothing to update.",
        "data": {"organization": _org_payload(org, membership.role, *_counts(db, organization_id))},
    }


# ---------------------------------------------------------------------------
# Members
# ---------------------------------------------------------------------------

@router.get("/{organization_id}/members")
def list_org_members(
    organization_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    me = require_org_member(db, organization_id, current_user.id)

    rows = (
        db.query(OrganizationMember, User)
        .join(User, User.id == OrganizationMember.user_id)
        .filter(OrganizationMember.organization_id == organization_id)
        .order_by(OrganizationMember.created_at.asc())
        .all()
    )

    rank = {"owner": 0, "admin": 1, "member": 2}
    members = [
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

    return {"success": True, "data": {"members": members, "my_role": me.role}}


@router.patch("/{organization_id}/members/{user_id}")
def change_org_member_role(
    organization_id: UUID,
    user_id: UUID,
    request: OrgMemberRoleUpdate,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Change a member's role (organization owner only)."""
    actor_id = current_user.id
    require_org_member(db, organization_id, actor_id, minimum_role="owner")

    if user_id == actor_id:
        raise HTTPException(status_code=400, detail="You cannot change your own role.")

    target = require_org_member(db, organization_id, user_id)
    old_role = target.role

    if old_role == "owner":
        raise HTTPException(status_code=403, detail="The organization owner's role cannot be changed.")

    if old_role != request.role:
        target.role = request.role
        _audit(
            db, actor_id, "organization.member_role_changed", organization_id, http_request,
            target_user_id=user_id, old_role=old_role, new_role=request.role,
        )
        _commit(db, "Could not change the role.")

    return {"success": True, "message": f"Role changed to {request.role}."}


@router.delete("/{organization_id}/members/{user_id}")
def remove_org_member(
    organization_id: UUID,
    user_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove someone from the organization and its workspaces (admins and owners)."""
    actor_id = current_user.id
    actor = require_org_member(db, organization_id, actor_id, minimum_role="admin")

    if user_id == actor_id:
        raise HTTPException(status_code=400, detail="Use 'Leave organization' to remove yourself.")

    target = require_org_member(db, organization_id, user_id)

    if target.role == "owner":
        raise HTTPException(status_code=403, detail="The organization owner cannot be removed.")

    if target.role == "admin" and actor.role != "owner":
        raise HTTPException(status_code=403, detail="Only the organization owner can remove an admin.")

    removed_role = target.role
    workspace_memberships = _remove_from_org_workspaces(db, organization_id, user_id)
    db.delete(target)

    _audit(
        db, actor_id, "organization.member_removed", organization_id, http_request,
        target_user_id=user_id, role=removed_role,
        workspace_memberships_removed=workspace_memberships,
    )
    _commit(db, "Could not remove the member.")

    return {"success": True, "message": "Member removed from the organization."}


@router.post("/{organization_id}/leave")
def leave_organization(
    organization_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Leave an organization (and its workspaces). Not allowed for the owner."""
    user_id = current_user.id
    membership = require_org_member(db, organization_id, user_id)

    if membership.role == "owner":
        raise HTTPException(
            status_code=400,
            detail="The owner cannot leave the organization.",
        )

    role = membership.role
    workspace_memberships = _remove_from_org_workspaces(db, organization_id, user_id)
    db.delete(membership)

    _audit(
        db, user_id, "organization.member_left", organization_id, http_request,
        role=role, workspace_memberships_removed=workspace_memberships,
    )
    _commit(db, "Could not leave the organization.")

    return {"success": True, "message": "You have left the organization."}


# ---------------------------------------------------------------------------
# Organization workspaces
# ---------------------------------------------------------------------------

@router.get("/{organization_id}/workspaces")
def list_org_workspaces(
    organization_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Admins/owners see every workspace; members see the ones they belong to."""
    user_id = current_user.id
    me = require_org_member(db, organization_id, user_id)

    query = db.query(Workspace).filter(
        Workspace.organization_id == organization_id,
        Workspace.deleted_at.is_(None),
    )

    if me.role == "member":
        query = query.join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id).filter(
            WorkspaceMember.user_id == user_id
        )

    workspaces = [
        {
            "id": str(w.id),
            "name": w.name,
            "description": w.description,
            "created_at": w.created_at.isoformat() if w.created_at else None,
        }
        for w in query.order_by(Workspace.created_at.asc()).all()
    ]

    return {"success": True, "data": {"workspaces": workspaces}}


@router.post("/{organization_id}/workspaces", status_code=status.HTTP_201_CREATED)
def create_org_workspace(
    organization_id: UUID,
    request: OrgWorkspaceCreate,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a workspace inside the organization (admins and owners)."""
    user_id = current_user.id
    require_org_member(db, organization_id, user_id, minimum_role="admin")

    workspace = Workspace(
        name=request.name,
        description=request.description,
        owner_id=user_id,
        organization_id=organization_id,
    )
    db.add(workspace)
    db.flush()

    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user_id, role="owner"))
    _audit(
        db, user_id, "organization.workspace_created", organization_id, http_request,
        workspace_id=workspace.id,
    )
    _commit(db, "Could not create the workspace.")

    return {
        "success": True,
        "message": "Workspace created in the organization.",
        "data": {"workspace": {"id": str(workspace.id), "name": request.name}},
    }


@router.post("/{organization_id}/workspaces/{workspace_id}/attach")
def attach_workspace(
    organization_id: UUID,
    workspace_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Move one of your personal workspaces into the organization.
    You must own the workspace and be an admin/owner of the organization.
    """
    user_id = current_user.id
    require_org_member(db, organization_id, user_id, minimum_role="admin")

    membership = get_membership(db, workspace_id, user_id)

    if membership is None or membership.role != "owner":
        raise HTTPException(status_code=404, detail="Workspace not found.")

    workspace = db.get(Workspace, workspace_id)

    if workspace.organization_id is not None:
        raise HTTPException(status_code=400, detail="This workspace already belongs to an organization.")

    workspace.organization_id = organization_id
    _audit(
        db, user_id, "organization.workspace_attached", organization_id, http_request,
        workspace_id=workspace_id,
    )
    _commit(db, "Could not move the workspace.")

    return {"success": True, "message": f"{workspace.name} now belongs to the organization."}