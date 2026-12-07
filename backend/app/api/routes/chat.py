import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.document import Document
from app.models.user import User
from app.schemas.chat import ChatRequest
from app.services.rag_service import ask_question
from app.core.security import get_current_user
from app.core.workspace_access import (
    get_default_workspace_id,
    require_workspace_member,
)
from app.services.audit_service import create_audit_log

logger = logging.getLogger(__name__)

router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _record_chat_failure(
    db: Session,
    user_id: UUID,
    workspace_id: UUID,
    document_id: UUID | None,
    top_k: int | None,
    status_code: int,
    error: Exception,
) -> None:
    """
    Record chat.request_failed.

    Never stores the question, the answer or the error message:
    questions can be sensitive, and error messages can contain
    document text. An audit failure is logged and never masks
    the original chat error.
    """
    try:
        create_audit_log(
            db=db,
            user_id=user_id,
            action="chat.request_failed",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "document_id": str(document_id) if document_id else None,
                "top_k": top_k,
                "status_code": status_code,
                "error_type": type(error).__name__,
            },
        )
        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to record chat.request_failed audit event.")


@router.post("/chat")
def chat_with_documents(
    request: ChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Secure chat endpoint.

    Only retrieves documents from a workspace the user is a member of.
    The workspace is the one named in the request, or the user's
    default workspace if none is given.
    """

    # Captured once, so error handling never depends on expired ORM objects.
    user_id = current_user.id

    # Step 1: Resolve the workspace and check membership
    workspace_id = request.workspace_id or get_default_workspace_id(db, user_id)

    if workspace_id is None:
        raise HTTPException(
            status_code=403,
            detail="No workspace is assigned to this account."
        )

    # Asking questions only reads documents: any member may chat.
    require_workspace_member(db, workspace_id, user_id, minimum_role="viewer")

    # Step 2: Validate selected document ownership
    document_id = None

    if request.document_id:
        try:
            document_id = UUID(str(request.document_id))
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(
                status_code=400,
                detail="Invalid document ID."
            )

        document = (
            db.query(Document)
            .filter(
                Document.id == document_id,
                Document.workspace_id == workspace_id
            )
            .first()
        )

        if document is None:
            raise HTTPException(
                status_code=404,
                detail="Document not found or access denied."
            )

    # Step 3: Execute workspace-restricted RAG
    try:
        result = ask_question(
            db=db,
            question=request.question,
            workspace_id=str(workspace_id),
            document_id=document_id,
            top_k=request.top_k
        )

        # Step 4: Record successful AI interaction
        create_audit_log(
            db=db,
            user_id=user_id,
            action="chat.response_generated",
            resource_type="workspace",
            resource_id=workspace_id,
            details={
                "workspace_id": str(workspace_id),
                "document_id": (
                    str(document_id) if document_id else None
                ),
                "retrieved_chunks": result.get("retrieved_chunks", 0),
                "top_k": request.top_k,
            }
        )

        # Save the audit record
        db.commit()

        return {
            "success": True,
            "data": result
        }

    except ValueError as error:
        db.rollback()

        _record_chat_failure(
            db=db,
            user_id=user_id,
            workspace_id=workspace_id,
            document_id=document_id,
            top_k=request.top_k,
            status_code=400,
            error=error,
        )

        raise HTTPException(
            status_code=400,
            detail=str(error)
        )

    except Exception as error:
        db.rollback()

        _record_chat_failure(
            db=db,
            user_id=user_id,
            workspace_id=workspace_id,
            document_id=document_id,
            top_k=request.top_k,
            status_code=500,
            error=error,
        )

        raise