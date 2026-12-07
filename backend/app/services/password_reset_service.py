"""
Password reset tokens: creation, rate limiting and single-use checks.

None of these functions commit. The caller controls the transaction.
"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.password_reset_token import PasswordResetToken


class ResetTokenInvalid(Exception):
    """Unknown, used, superseded or expired reset token."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def count_recent_requests(db: Session, user_id: UUID) -> int:
    """Reset links created for this user in the last hour."""
    since = _now() - timedelta(hours=1)

    return (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.user_id == user_id,
            PasswordResetToken.created_at >= since,
        )
        .count()
    )


def invalidate_user_tokens(db: Session, user_id: UUID) -> int:
    """Make every still-usable reset link of a user unusable."""
    return (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.user_id == user_id,
            PasswordResetToken.used_at.is_(None),
        )
        .update(
            {PasswordResetToken.used_at: _now()},
            synchronize_session=False,
        )
    )


def create_reset_token(
    db: Session,
    user_id: UUID,
    ip_address: str | None,
) -> str:
    """
    Create a new reset link and return the raw token.

    Older unused links are invalidated, so only the newest email works.
    """
    invalidate_user_tokens(db, user_id)

    raw_token = secrets.token_urlsafe(32)

    db.add(
        PasswordResetToken(
            user_id=user_id,
            token_hash=hash_reset_token(raw_token),
            expires_at=_now() + timedelta(minutes=settings.password_reset_token_minutes),
            ip_address=ip_address,
        )
    )
    db.flush()

    return raw_token


def consume_reset_token(db: Session, raw_token: str) -> PasswordResetToken:
    """Validate a reset token and mark it used. Raises ResetTokenInvalid."""
    token_row = (
        db.query(PasswordResetToken)
        .filter(PasswordResetToken.token_hash == hash_reset_token(raw_token))
        .with_for_update()
        .first()
    )

    if token_row is None or token_row.used_at is not None:
        raise ResetTokenInvalid()

    now = _now()

    if token_row.expires_at <= now:
        raise ResetTokenInvalid()

    token_row.used_at = now
    return token_row