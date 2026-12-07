"""Email verification tokens.

Same security model as password reset tokens:
- only the SHA-256 hash of the token is stored
- single use, expires after EMAIL_VERIFICATION_TOKEN_HOURS
- issuing a new token invalidates older unused ones
None of these functions commit; the caller owns the transaction.
"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.email_verification_token import EmailVerificationToken


class VerificationTokenInvalid(Exception):
    """Token is unknown, already used, or expired."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def hash_verification_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def count_recent_requests(db: Session, user_id) -> int:
    since = _now() - timedelta(hours=1)
    count = db.scalar(
        select(func.count())
        .select_from(EmailVerificationToken)
        .where(
            EmailVerificationToken.user_id == user_id,
            EmailVerificationToken.created_at >= since,
        )
    )
    return count or 0


def invalidate_user_tokens(db: Session, user_id) -> None:
    db.execute(
        update(EmailVerificationToken)
        .where(
            EmailVerificationToken.user_id == user_id,
            EmailVerificationToken.used_at.is_(None),
        )
        .values(used_at=_now())
    )


def create_verification_token(db: Session, user_id, ip_address: str | None) -> str:
    """Create a new token and return the RAW value (only ever sent by email)."""
    invalidate_user_tokens(db, user_id)

    raw_token = secrets.token_urlsafe(32)
    db.add(
        EmailVerificationToken(
            user_id=user_id,
            token_hash=hash_verification_token(raw_token),
            expires_at=_now() + timedelta(hours=settings.email_verification_token_hours),
            ip_address=ip_address,
        )
    )
    db.flush()
    return raw_token


def consume_verification_token(db: Session, raw_token: str):
    """Mark the token used and return its user_id, or raise VerificationTokenInvalid."""
    token = db.scalar(
        select(EmailVerificationToken)
        .where(EmailVerificationToken.token_hash == hash_verification_token(raw_token))
        .with_for_update()
    )

    if token is None or token.used_at is not None or token.expires_at <= _now():
        raise VerificationTokenInvalid()

    token.used_at = _now()
    db.flush()
    return token.user_id