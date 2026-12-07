import uuid

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class WorkspaceInvitation(Base):
    """
    An email invitation to join a workspace.

    Only the SHA-256 hash of the invitation token is stored. The raw
    token is sent once, by email, in the URL fragment.
    """

    __tablename__ = "workspace_invitations"

    __table_args__ = (
        # Owners are never invited: ownership is transferred instead.
        CheckConstraint(
            "role IN ('admin', 'editor', 'viewer')",
            name="ck_workspace_invitations_role",
        ),
        # At most one pending invitation per email per workspace.
        Index(
            "uq_workspace_invitations_one_pending",
            "workspace_id",
            "email",
            unique=True,
            postgresql_where=text("accepted_at IS NULL AND revoked_at IS NULL"),
        ),
    )

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    workspace_id = Column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Stored lower-case.
    email = Column(String(255), nullable=False, index=True)

    role = Column(String(20), nullable=False)

    token_hash = Column(String(64), nullable=False, unique=True)

    invited_by_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    expires_at = Column(DateTime(timezone=True), nullable=False)

    accepted_at = Column(DateTime(timezone=True), nullable=True)

    accepted_by_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    revoked_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )