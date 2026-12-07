import uuid

from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    String,
    func,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class UserSession(Base):
    """
    One signed-in session (one browser or device).

    The refresh token itself is never stored, only its SHA-256 hash.
    Each refresh rotates the token: the old row is revoked and points
    to its replacement via replaced_by_id. All rows created from one
    login share the same family_id, so a reused (stolen) token can
    end the whole family at once.
    """

    __tablename__ = "user_sessions"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    family_id = Column(
        UUID(as_uuid=True),
        nullable=False,
        index=True,
    )

    refresh_token_hash = Column(
        String(64),
        nullable=False,
        unique=True,
    )

    expires_at = Column(
        DateTime(timezone=True),
        nullable=False,
    )

    last_used_at = Column(
        DateTime(timezone=True),
        nullable=True,
    )

    revoked_at = Column(
        DateTime(timezone=True),
        nullable=True,
    )

    revoked_reason = Column(
        String(50),
        nullable=True,
    )

    replaced_by_id = Column(
        UUID(as_uuid=True),
        ForeignKey("user_sessions.id", ondelete="SET NULL"),
        nullable=True,
    )

    ip_address = Column(
        String(45),
        nullable=True,
    )

    user_agent = Column(
        String(255),
        nullable=True,
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )