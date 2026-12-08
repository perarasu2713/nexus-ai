"""Workspace dashboard numbers. Counts only, never document or chat content."""

from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.conversation import Conversation
from app.models.document import Document
from app.models.document_chunk import DocumentChunk
from app.models.message import Message
from app.models.user import User
from app.models.workspace_member import WorkspaceMember
from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member

router = APIRouter()

RECENT_DOCUMENTS = 5


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@router.get("/stats")
def workspace_stats(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id
    access = require_workspace_member(db, workspace_id, user_id, minimum_role="viewer")

    status_counts = dict(
        db.query(Document.status, func.count(Document.id))
        .filter(Document.workspace_id == workspace_id)
        .group_by(Document.status)
        .all()
    )

    storage_bytes = (
        db.query(func.coalesce(func.sum(Document.file_size), 0))
        .filter(Document.workspace_id == workspace_id)
        .scalar()
    )

    total_chunks = (
        db.query(func.count(DocumentChunk.id))
        .join(Document, Document.id == DocumentChunk.document_id)
        .filter(Document.workspace_id == workspace_id)
        .scalar()
    )

    # Conversations are private, so these are the current user's own.
    my_conversations = (
        db.query(func.count(Conversation.id))
        .filter(
            Conversation.workspace_id == workspace_id,
            Conversation.user_id == user_id,
        )
        .scalar()
    )

    my_questions = (
        db.query(func.count(Message.id))
        .join(Conversation, Conversation.id == Message.conversation_id)
        .filter(
            Conversation.workspace_id == workspace_id,
            Conversation.user_id == user_id,
            Message.role == "user",
        )
        .scalar()
    )

    members = (
        db.query(func.count())
        .select_from(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == workspace_id)
        .scalar()
    )

    recent_documents = (
        db.query(Document)
        .filter(Document.workspace_id == workspace_id)
        .order_by(Document.created_at.desc())
        .limit(RECENT_DOCUMENTS)
        .all()
    )

    return {
        "success": True,
        "data": {
            "role": access.role,
            "documents": {
                "total": sum(status_counts.values()),
                "completed": status_counts.get("completed", 0),
                "processing": status_counts.get("processing", 0),
                "failed": status_counts.get("failed", 0),
                "storage_bytes": int(storage_bytes or 0),
                "chunks": int(total_chunks or 0),
            },
            "conversations": int(my_conversations or 0),
            "questions_asked": int(my_questions or 0),
            "members": int(members or 0),
            "recent_documents": [
                {
                    "document_id": str(d.id),
                    "filename": d.filename,
                    "file_type": d.file_type,
                    "status": d.status,
                    "created_at": d.created_at.isoformat() if d.created_at else None,
                }
                for d in recent_documents
            ],
        },
    }
