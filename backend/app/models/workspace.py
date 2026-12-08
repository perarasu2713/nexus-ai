import uuid

from sqlalchemy import Column, String, DateTime, ForeignKey, func
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class Workspace(Base):
    __tablename__ = "workspaces"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    name = Column(String(150), nullable=False)

    description = Column(String(500), nullable=True)

    owner_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Soft delete: set when the owner deletes the workspace. Hidden from
    # everyone immediately; restorable for 30 days.
    deleted_at = Column(DateTime(timezone=True), nullable=True, index=True)

    deleted_by_id = Column(
        UUID(as_uuid=True),
        ForeignKey(
            "users.id",
            ondelete="SET NULL",
            name="fk_workspaces_deleted_by_id_users",
        ),
        nullable=True,
    )


    # Organization that owns this workspace. NULL = personal workspace.
    # RESTRICT: an organization that still has workspaces cannot be deleted.
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey(
            "organizations.id",
            ondelete="RESTRICT",
            name="fk_workspaces_organization_id_organizations",
        ),
        nullable=True,
        index=True,
    )