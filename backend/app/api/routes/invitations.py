"""
Workspace invitations.

Admins and owners invite people by email. The invited person accepts
the link while signed in with that same email address.

Routes:
- POST   /workspaces/{workspace_id}/invitations                  (admin+)
- GET    /workspaces/{workspace_id}/invitations                  (admin+)
- DELETE /workspaces/{workspace_id}/invitations/{invitation_id}  (admin+)
- POST   /invitations/preview   (public: shows what the link is for)
- POST   /invitations/accept    (signed in as the invited email)
"""

import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user
from app.core.workspace_access import get_membership, require_workspace_member
from app.database import SessionLocal
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_invitation import WorkspaceInvitation
from app.models.workspace_member import WorkspaceMember
from app.schemas.invitation import InvitationCreate, InvitationTokenRequest
from app.services import invitation_service
from app.services.audit_service import create_audit_log
from app.services.email_service import send_workspace_invitation_email

logger = logging.getLogger(__name__)

router = APIRouter()

INVALID_INVITATION_MESSAGE = (
    "This invitation is invalid, has expired or has already been used. "
    "Please ask for a new one."
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _client_ip(http_request: Request) -> str | None:
    return http_request.client.host if http_request.client else None


def _invitation_link(raw_token: str) -> str:
    # Token in the URL fragment (#): never sent to servers or Referer headers.
    return f"{settings.frontend_base_url.rstrip('/')}/invite#token={raw_token}"


def _invitation_payload(invitation: WorkspaceInvitation) -> dict[str, Any]:
    return {
        "id": str(invitation.id),
        "email": invitation.email,
        "role": invitation.role,
        "expires_at": invitation.expires_at.isoformat(),
        "created_at": invitation.created_at.isoformat() if invitation.created_at else None,
    }


# ---------------------------------------------------------------------------
# Managing invitations (workspace admins and owners)
# ---------------------------------------------------------------------------

@router.post(
    "/workspaces/{workspace_id}/invitations",
    status_code=status.HTTP_201_CREATED,
)
def invite_member(
    workspace_id: UUID,
    request: InvitationCreate,
    http_request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Invite someone by email. Inviting the same email again sends a fresh link."""
    user_id = current_user.id
    membership = require_workspace_member(db, workspace_id, user_id, minimum_role="admin")

    inviter = db.get(User, user_id)

    if inviter is None or inviter.email_verified_at is None:
        raise HTTPException(
            status_code=403,
            detail="Verify your email address before inviting people.",
        )

    if request.role == "admin" and membership.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Only the workspace owner can invite admins.",
        )

    email = str(request.email).lower()

    if email == inviter.email.lower():
        raise HTTPException(status_code=400, detail="You are already a member of this workspace.")

    existing_user = db.query(User).filter(User.email == email).first()

    if existing_user is not None and get_membership(db, workspace_id, existing_user.id):
        raise HTTPException(
            status_code=409,
            detail="This person is already a member of the workspace.",
        )

    if (
        invitation_service.count_recent_invitations(db, workspace_id)
        >= invitation_service.MAX_INVITATIONS_PER_WORKSPACE_PER_HOUR
    ):
        raise HTTPException(
            status_code=429,
            detail="Too many invitations sent from this workspace. Please try again later.",
        )

    workspace = db.get(Workspace, workspace_id)
    workspace_name = workspace.name
    inviter_name = inviter.full_name

    try:
        invitation, raw_token = invitation_service.create_invitation(
            db,
            workspace_id=workspace_id,
            email=email,
            role=request.role,
            invited_by_id=user_id,
        )

        # The invitee's email address is kept in the invitation row only.
        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.invitation_sent",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "invitation_id": str(invitation.id),
                "role": request.role,
                "ip_address": _client_ip(http_request),
            },
        )

        payload = _invitation_payload(invitation)
        db.commit()

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="An invitation for this email was just created. Please refresh.",
        )

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Creating an invitation failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not create the invitation. Please try again.",
        )

    background_tasks.add_task(
        send_workspace_invitation_email,
        email,
        inviter_name,
        workspace_name,
        request.role,
        _invitation_link(raw_token),
    )

    return {
        "success": True,
        "message": f"Invitation sent to {email}.",
        "data": {"invitation": payload},
    }


@router.get("/workspaces/{workspace_id}/invitations")
def list_pending_invitations(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Pending (not accepted, revoked or expired) invitations."""
    require_workspace_member(db, workspace_id, current_user.id, minimum_role="admin")

    now = datetime.now(timezone.utc)
    invitations = (
        db.query(WorkspaceInvitation)
        .filter(
            WorkspaceInvitation.workspace_id == workspace_id,
            WorkspaceInvitation.accepted_at.is_(None),
            WorkspaceInvitation.revoked_at.is_(None),
            WorkspaceInvitation.expires_at > now,
        )
        .order_by(WorkspaceInvitation.created_at.desc())
        .all()
    )

    return {
        "success": True,
        "data": {"invitations": [_invitation_payload(i) for i in invitations]},
    }


@router.delete("/workspaces/{workspace_id}/invitations/{invitation_id}")
def revoke_invitation(
    workspace_id: UUID,
    invitation_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Cancel a pending invitation so its link stops working."""
    user_id = current_user.id
    require_workspace_member(db, workspace_id, user_id, minimum_role="admin")

    invitation = (
        db.query(WorkspaceInvitation)
        .filter(
            WorkspaceInvitation.id == invitation_id,
            WorkspaceInvitation.workspace_id == workspace_id,
        )
        .with_for_update()
        .first()
    )

    if invitation is None or not invitation_service.is_pending(invitation):
        raise HTTPException(status_code=404, detail="Pending invitation not found.")

    try:
        invitation.revoked_at = datetime.now(timezone.utc)

        create_audit_log(
            db=db,
            user_id=user_id,
            action="workspace.invitation_revoked",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "invitation_id": str(invitation_id),
                "ip_address": _client_ip(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Revoking an invitation failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not cancel the invitation. Please try again.",
        )

    return {"success": True, "message": "Invitation cancelled."}


# ---------------------------------------------------------------------------
# Using an invitation link (the invited person)
# ---------------------------------------------------------------------------

@router.post("/invitations/preview")
def preview_invitation(
    request: InvitationTokenRequest,
    db: Session = Depends(get_db),
):
    """
    What an invitation link is for, so the page can show it before
    sign-in. Only someone holding the token can call this usefully.
    """
    try:
        invitation = invitation_service.find_invitation(db, request.token)
    except invitation_service.InvitationInvalid:
        raise HTTPException(status_code=400, detail=INVALID_INVITATION_MESSAGE)

    workspace = db.get(Workspace, invitation.workspace_id)

    if workspace is None or workspace.deleted_at is not None:
        raise HTTPException(status_code=400, detail=INVALID_INVITATION_MESSAGE)

    inviter = db.get(User, invitation.invited_by_id) if invitation.invited_by_id else None

    return {
        "success": True,
        "data": {
            "workspace_name": workspace.name if workspace else None,
            "inviter_name": inviter.full_name if inviter else None,
            "email": invitation.email,
            "role": invitation.role,
            "expires_at": invitation.expires_at.isoformat(),
        },
    }


@router.post("/invitations/accept")
def accept_invitation(
    request: InvitationTokenRequest,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Join the workspace. Must be signed in with the invited email address."""
    user_id = current_user.id

    try:
        invitation = invitation_service.find_invitation(db, request.token, for_update=True)
    except invitation_service.InvitationInvalid:
        raise HTTPException(status_code=400, detail=INVALID_INVITATION_MESSAGE)

    user = db.get(User, user_id)

    if user is None or user.email.lower() != invitation.email:
        raise HTTPException(
            status_code=403,
            detail=(
                "This invitation was sent to a different email address. "
                "Sign in with that address to accept it."
            ),
        )

    workspace_id = invitation.workspace_id
    workspace = db.get(Workspace, workspace_id)

    if workspace is None or workspace.deleted_at is not None:
        raise HTTPException(status_code=400, detail=INVALID_INVITATION_MESSAGE)

    existing = get_membership(db, workspace_id, user_id)

    try:
        if existing is None:
            db.add(
                WorkspaceMember(
                    workspace_id=workspace_id,
                    user_id=user_id,
                    role=invitation.role,
                    invited_by_id=invitation.invited_by_id,
                )
            )
            role = invitation.role
        else:
            role = existing.role

        invitation_service.mark_accepted(db, invitation, user_id)

        # Opening the emailed link proves the user controls this inbox.
        if user.email_verified_at is None:
            user.email_verified_at = datetime.now(timezone.utc)

        if existing is None:
            create_audit_log(
                db=db,
                user_id=user_id,
                action="workspace.member_joined",
                resource_type="workspace",
                resource_id=workspace_id,
                details={
                    "workspace_id": str(workspace_id),
                    "invitation_id": str(invitation.id),
                    "role": role,
                    "ip_address": _client_ip(http_request),
                },
            )

        workspace_name = workspace.name
        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Accepting an invitation failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not accept the invitation. Please try again.",
        )

    return {
        "success": True,
        "message": f"You have joined {workspace_name}.",
        "data": {
            "workspace": {
                "id": str(workspace_id),
                "name": workspace_name,
                "role": role,
            }
        },
    }