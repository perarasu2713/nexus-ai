"""
Extraction Studio endpoint: fills a table (documents x fields) and streams
every row as soon as it is ready (SSE).

Events, one JSON object per `data:` line:
  {"type": "start", "documents": [{document_id, filename}], "fields": [...]}
  {"type": "row_start", "document_id": ...}
  {"type": "row", "document_id": ..., "filename": ..., "cells": {...}, "ms": ..., "passages": n}
  {"type": "row_error", "document_id": ..., "detail": ...}
  {"type": "done", "stats": {...}}
  {"type": "error", "detail": ...}

Field values are never stored or logged; the audit log gets counts only.
"""

import json
import logging
from time import perf_counter
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member
from app.database import SessionLocal
from app.models.document import Document
from app.models.user import User
from app.services.audit_service import create_audit_log
from app.services.extraction_service import extract_document

logger = logging.getLogger(__name__)

router = APIRouter()

MAX_FIELDS = 10
MAX_DOCUMENTS = 25


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class ExtractField(BaseModel):
    name: str = Field(..., min_length=1, max_length=40)
    hint: str = Field("", max_length=160)

    @field_validator("name", "hint")
    @classmethod
    def clean(cls, value: str) -> str:
        return " ".join(value.split())


class ExtractRequest(BaseModel):
    workspace_id: UUID
    fields: list[ExtractField] = Field(..., min_length=1, max_length=MAX_FIELDS)
    document_ids: list[UUID] | None = Field(None, max_length=MAX_DOCUMENTS)

    @field_validator("fields")
    @classmethod
    def unique_names(cls, fields: list[ExtractField]) -> list[ExtractField]:
        seen, unique = set(), []
        for f in fields:
            key = f.name.lower()
            if f.name and key not in seen:
                seen.add(key)
                unique.append(f)
        if not unique:
            raise ValueError("Add at least one field.")
        return unique


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.post("/extract/run")
def run_extraction(
    payload: ExtractRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id
    workspace_id = payload.workspace_id

    # Reading documents only: any workspace member may extract.
    require_workspace_member(db, workspace_id, user_id, minimum_role="viewer")

    query = db.query(Document).filter(
        Document.workspace_id == workspace_id,
        Document.status == "completed",
    )
    if payload.document_ids:
        query = query.filter(Document.id.in_(payload.document_ids))
    documents = query.order_by(Document.created_at.desc()).limit(MAX_DOCUMENTS).all()

    if not documents:
        raise HTTPException(
            status_code=400,
            detail="No ready documents to extract from. Upload documents first.",
        )

    docs = [{"document_id": str(d.id), "filename": d.filename} for d in documents]
    fields = [{"name": f.name, "hint": f.hint} for f in payload.fields]

    def generate():
        started = perf_counter()
        work_db = SessionLocal()
        counts = {"verified": 0, "check": 0, "missing": 0}
        rows_done = 0
        failed = 0

        try:
            yield _sse({"type": "start", "documents": docs, "fields": [f["name"] for f in fields]})

            for doc in docs:
                row_started = perf_counter()
                yield _sse({"type": "row_start", "document_id": doc["document_id"]})
                try:
                    row = extract_document(work_db, workspace_id, doc, fields)
                except RuntimeError as error:
                    # Ollama down / invalid JSON: report it on this row and carry on.
                    failed += 1
                    message = str(error) if "Ollama" in str(error) else "The AI could not read this document. Try again."
                    yield _sse({"type": "row_error", "document_id": doc["document_id"], "detail": message})
                    if "Cannot connect to Ollama" in str(error):
                        yield _sse({"type": "error", "detail": str(error)})
                        return
                    continue

                for cell in row["cells"].values():
                    counts[cell["status"]] += 1
                rows_done += 1

                yield _sse({
                    "type": "row",
                    "document_id": doc["document_id"],
                    "filename": doc["filename"],
                    "cells": row["cells"],
                    "passages": row["passages"],
                    "ms": round((perf_counter() - row_started) * 1000),
                })

            filled = counts["verified"] + counts["check"]
            stats = {
                "documents": rows_done,
                "failed": failed,
                "fields": len(fields),
                "cells": rows_done * len(fields),
                "verified": counts["verified"],
                "check": counts["check"],
                "missing": counts["missing"],
                "verified_rate": round(100 * counts["verified"] / filled) if filled else None,
                "total_ms": round((perf_counter() - started) * 1000),
            }

            create_audit_log(
                db=work_db,
                user_id=user_id,
                action="extract.completed",
                resource_type="workspace",
                resource_id=workspace_id,
                details={
                    "workspace_id": str(workspace_id),
                    "documents": rows_done,
                    "fields": len(fields),
                    "verified": counts["verified"],
                    "check": counts["check"],
                    "missing": counts["missing"],
                },
            )
            work_db.commit()

            yield _sse({"type": "done", "stats": stats})

        except Exception:
            work_db.rollback()
            logger.exception("Extraction failed.")
            yield _sse({"type": "error", "detail": "Extraction stopped unexpectedly. Please try again."})

        finally:
            work_db.close()

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
