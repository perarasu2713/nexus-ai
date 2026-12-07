
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog


def create_audit_log(
    db: Session,
    user_id: UUID | None,
    action: str,
    resource_type: str | None = None,
    resource_id: UUID | None = None,
    details: dict[str, Any] | None = None,
) -> AuditLog:
    """
    Record a user activity in the audit_logs table.

    This function adds the log to the current database
    transaction. The caller controls commit or rollback.
    """

    audit_entry = AuditLog(
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details or {},
    )

    db.add(audit_entry)

    return audit_entry
