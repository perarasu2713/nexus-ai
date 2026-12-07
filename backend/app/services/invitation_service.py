"""
Workspace invitation tokens.

Same security model as password reset and email verification tokens:
- only the SHA-256 hash of the token is stored
- single use, expires after INVITATION_TTL_DAYS
- inviting the same email again replaces the pending invitation
None of these functions commit; the caller owns the transaction.
"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import func, update
from sqlalchemy.orm import Session

from app.models.workspace_invitation import WorkspaceInvitation

INVITATION_TTL_DAYS = 7
MAX_INVITATIONS_PER_WORKSPACE_PER_HOUR = 20


class InvitationInvalid(Exception):
    """Unknown, used, revoked or expired invitation token."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def hash_invitation_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def count_recent_invitations(db: Session, workspace_id: UUID) -> int:
    since = _now() - timedelta(hours=1)
    return (
        db.query(func.count(WorkspaceInvitation.id))
        .filter(
            WorkspaceInvitation.workspace_id == workspace_id,
            WorkspaceInvitation.created_at >= since,
        )
        .scalar()
        or 0
    )


def revoke_pending_for_email(db: Session, workspace_id: UUID, email: str) -> int:
    """End any pending invitation for this email (expired or not)."""
    return db.execute(
        update(WorkspaceInvitation)
        .where(
            WorkspaceInvitation.workspace_id == workspace_id,
            WorkspaceInvitation.email == email,
            WorkspaceInvitation.accepted_at.is_(None),
            WorkspaceInvitation.revoked_at.is_(None),
        )
        .values(revoked_at=_now())
    ).rowcount


def create_invitation(
    db: Session,
    workspace_id: UUID,
    email: str,
    role: str,
    invited_by_id: UUID,
) -> tuple[WorkspaceInvitation, str]:
    """Create an invitation and return it with the RAW token (email only)."""
    revoke_pending_for_email(db, workspace_id, email)
    db.flush()

    raw_token = secrets.token_urlsafe(32)
    invitation = WorkspaceInvitation(
        workspace_id=workspace_id,
        email=email,
        role=role,
        token_hash=hash_invitation_token(raw_token),
        invited_by_id=invited_by_id,
        expires_at=_now() + timedelta(days=INVITATION_TTL_DAYS),
    )
    db.add(invitation)
    db.flush()

    return invitation, raw_token


def is_pending(invitation: WorkspaceInvitation) -> bool:
    return (
        invitation.accepted_at is None
        and invitation.revoked_at is None
        and invitation.expires_at > _now()
    )


def find_invitation(
    db: Session,
    raw_token: str,
    for_update: bool = False,
) -> WorkspaceInvitation:
    """The pending invitation for a token, or raise InvitationInvalid."""
    query = db.query(WorkspaceInvitation).filter(
        WorkspaceInvitation.token_hash == hash_invitation_token(raw_token)
    )

    if for_update:
        query = query.with_for_update()

    invitation = query.first()

    if invitation is None or not is_pending(invitation):
        raise InvitationInvalid()

    return invitation


def mark_accepted(db: Session, invitation: WorkspaceInvitation, user_id: UUID) -> None:
    invitation.accepted_at = _now()
    invitation.accepted_by_id = user_id
    db.flush()