from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class AuditLogItem(BaseModel):
    """A single audit event, as returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    action: str
    resource_type: str | None
    resource_id: UUID | None
    details: dict[str, Any] | None
    created_at: datetime


class PaginationInfo(BaseModel):
    page: int
    page_size: int
    total: int
    total_pages: int


class AuditLogListResponse(BaseModel):
    success: bool
    data: list[AuditLogItem]
    pagination: PaginationInfo