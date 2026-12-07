from datetime import datetime, timezone
from math import ceil

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.audit_log import AuditLog
from app.models.user import User
from app.core.security import get_current_user
from app.schemas.audit import (
    AuditLogItem,
    AuditLogListResponse,
    PaginationInfo,
)

router = APIRouter()

MAX_PAGE_SIZE = 100


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _as_utc(value: datetime | None) -> datetime | None:
    """Treat dates without a time zone as UTC; convert others to UTC."""
    if value is None:
        return None

    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)

    return value.astimezone(timezone.utc)


@router.get("/audit-logs", response_model=AuditLogListResponse)
def list_my_audit_logs(
    action: str | None = Query(default=None, max_length=100),
    resource_type: str | None = Query(default=None, max_length=100),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=MAX_PAGE_SIZE),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Read-only list of the signed-in user's own audit events.

    Scope is always limited to the current user. Organization-wide
    audit views for admins will be added with RBAC (Module 3).
    """
    date_from = _as_utc(date_from)
    date_to = _as_utc(date_to)

    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=400,
            detail="date_from must be earlier than date_to.",
        )

    query = db.query(AuditLog).filter(
        AuditLog.user_id == current_user.id
    )

    if action:
        query = query.filter(AuditLog.action == action)

    if resource_type:
        query = query.filter(AuditLog.resource_type == resource_type)

    if date_from:
        query = query.filter(AuditLog.created_at >= date_from)

    if date_to:
        query = query.filter(AuditLog.created_at <= date_to)

    total = query.count()

    rows = (
        query
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    return AuditLogListResponse(
        success=True,
        data=[AuditLogItem.model_validate(row) for row in rows],
        pagination=PaginationInfo(
            page=page,
            page_size=page_size,
            total=total,
            total_pages=ceil(total / page_size) if total else 0,
        ),
    )