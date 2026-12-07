"""
Refresh-token sessions with rotation and reuse detection.

- The raw refresh token is only ever sent to the browser (HttpOnly
  cookie). The database stores its SHA-256 hash.
- Every refresh replaces the token (rotation). The old row is revoked
  with reason "rotated" and points to its replacement.
- If a rotated token is presented again after the grace window, it was
  most likely stolen: the whole session family is revoked.

None of these functions commit. The caller controls the transaction.
"""

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.user_session import UserSession

REASON_ROTATED = "rotated"


class RefreshTokenInvalid(Exception):
    """Unknown, expired or already-ended refresh token."""


class RefreshTokenRace(Exception):
    """A just-rotated token was reused within the grace window."""


class RefreshTokenReused(Exception):
    """A rotated token was reused after the grace window: likely theft."""

    def __init__(self, user_id: UUID, family_id: UUID):
        super().__init__("Refresh token reuse detected.")
        self.user_id = user_id
        self.family_id = family_id


def _now() -> datetime:
    return datetime.now(timezone.utc)


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_session(
    db: Session,
    user_id: UUID,
    ip_address: str | None,
    user_agent: str | None,
    family_id: UUID | None = None,
) -> tuple[UserSession, str]:
    """Create a session row and return it with the raw refresh token."""
    raw_token = secrets.token_urlsafe(48)

    user_session = UserSession(
        user_id=user_id,
        family_id=family_id or uuid.uuid4(),
        refresh_token_hash=hash_refresh_token(raw_token),
        expires_at=_now() + timedelta(days=settings.refresh_token_expire_days),
        ip_address=ip_address,
        user_agent=user_agent[:255] if user_agent else None,
    )

    db.add(user_session)
    db.flush()

    return user_session, raw_token


def revoke_session_family(db: Session, family_id: UUID, reason: str) -> int:
    """End every still-active session in a family. Returns rows changed."""
    return (
        db.query(UserSession)
        .filter(
            UserSession.family_id == family_id,
            UserSession.revoked_at.is_(None),
        )
        .update(
            {
                UserSession.revoked_at: _now(),
                UserSession.revoked_reason: reason,
            },
            synchronize_session=False,
        )
    )


def revoke_all_user_sessions(db: Session, user_id: UUID, reason: str) -> int:
    """End every active session of a user (e.g. after a password change)."""
    return (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user_id,
            UserSession.revoked_at.is_(None),
        )
        .update(
            {
                UserSession.revoked_at: _now(),
                UserSession.revoked_reason: reason,
            },
            synchronize_session=False,
        )
    )


def rotate_session(
    db: Session,
    raw_token: str,
    ip_address: str | None,
    user_agent: str | None,
) -> tuple[UserSession, str]:
    """
    Exchange a valid refresh token for a new one in the same family.

    Raises RefreshTokenInvalid, RefreshTokenRace or RefreshTokenReused.
    On RefreshTokenReused the family revocation is pending in the
    transaction; the caller must commit it.
    """
    current = (
        db.query(UserSession)
        .filter(UserSession.refresh_token_hash == hash_refresh_token(raw_token))
        .with_for_update()
        .first()
    )

    if current is None:
        raise RefreshTokenInvalid("unknown token")

    now = _now()

    if current.revoked_at is not None:
        if current.revoked_reason == REASON_ROTATED:
            grace = timedelta(seconds=settings.refresh_reuse_grace_seconds)

            if now - current.revoked_at <= grace:
                raise RefreshTokenRace()

            revoke_session_family(db, current.family_id, "reuse_detected")
            raise RefreshTokenReused(current.user_id, current.family_id)

        raise RefreshTokenInvalid("session ended")

    if current.expires_at <= now:
        raise RefreshTokenInvalid("session expired")

    new_session, new_raw_token = create_session(
        db,
        user_id=current.user_id,
        ip_address=ip_address,
        user_agent=user_agent,
        family_id=current.family_id,
    )

    current.revoked_at = now
    current.revoked_reason = REASON_ROTATED
    current.replaced_by_id = new_session.id
    current.last_used_at = now

    return new_session, new_raw_token


def end_session_by_token(db: Session, raw_token: str, reason: str) -> UserSession | None:
    """
    End the session family that a refresh token belongs to.

    Returns the matching row only if something was actually ended,
    so repeated logouts do not create duplicate audit entries.
    """
    user_session = (
        db.query(UserSession)
        .filter(UserSession.refresh_token_hash == hash_refresh_token(raw_token))
        .first()
    )

    if user_session is None:
        return None

    ended = revoke_session_family(db, user_session.family_id, reason)

    return user_session if ended else None