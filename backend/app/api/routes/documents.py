import logging
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.document import Document
from app.models.document_chunk import DocumentChunk
from app.models.user import User
from app.models.workspace import Workspace
from app.core.security import get_current_user
from app.services.document_processor import process_document
from app.services.text_chunker import chunk_text
from app.services.embedding_storage_service import store_document_chunks
from app.services.audit_service import create_audit_log

logger = logging.getLogger(__name__)

router = APIRouter()

UPLOAD_DIR = Path(__file__).resolve().parents[2] / "storage" / "uploads"
MAX_FILE_SIZE = 10 * 1024 * 1024

ALLOWED_EXTENSIONS = {".pdf", ".docx"}


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _mark_processing_failed(
    db: Session,
    document_id: UUID,
    user_id: UUID,
    workspace_id: UUID,
    filename: str,
    file_type: str,
    file_size: int,
    error: Exception,
) -> None:
    """
    Mark a document as failed and record document.processing_failed.

    - Removes any chunks already stored for the document, so a failed
      document can never be used for AI answers.
    - Stores only the error class name, never the error message, because
      parser errors can contain document text.
    - An audit/database failure here is logged and never masks the
      original processing error.
    """
    try:
        db.query(DocumentChunk).filter(
            DocumentChunk.document_id == document_id
        ).delete(synchronize_session=False)

        failed_document = db.get(Document, document_id)

        if failed_document is not None:
            failed_document.status = "failed"

        create_audit_log(
            db=db,
            user_id=user_id,
            action="document.processing_failed",
            resource_type="document",
            resource_id=document_id,
            details={
                "filename": filename,
                "file_type": file_type,
                "file_size": file_size,
                "workspace_id": str(workspace_id),
                "error_type": type(error).__name__,
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception(
            "Failed to record document.processing_failed for document %s.",
            document_id,
        )


@router.post("/documents/upload")
def upload_document(
    file: UploadFile = File(...),
    workspace_id: UUID = Form(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    original_name = Path(file.filename or "").name
    extension = Path(original_name).suffix.lower()

    if not original_name:
        raise HTTPException(
            status_code=400,
            detail="A valid filename is required."
        )

    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Only PDF and DOCX files are supported."
        )

    workspace = db.get(Workspace, workspace_id)

    if workspace is None or workspace.owner_id != current_user.id:
        raise HTTPException(
            status_code=404,
            detail="Workspace not found or access denied."
        )

    # Captured once, so error handling never depends on expired ORM objects.
    user_id = current_user.id

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    stored_name = f"{uuid4()}{extension}"
    file_path = UPLOAD_DIR / stored_name
    file_size = 0
    document = None
    document_id = None

    try:
        with file_path.open("wb") as destination:
            while True:
                content = file.file.read(1024 * 1024)

                if not content:
                    break

                file_size += len(content)

                if file_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="Maximum upload size is 10 MB."
                    )

                destination.write(content)

        if file_size == 0:
            raise HTTPException(
                status_code=400,
                detail="The uploaded file is empty."
            )

        document = Document(
            filename=original_name,
            file_type=extension.lstrip("."),
            file_size=file_size,
            storage_path=str(file_path),
            status="processing",
            workspace_id=workspace_id,
            uploaded_by=user_id,
        )

        db.add(document)
        db.commit()
        db.refresh(document)

        document_id = document.id

        processed = process_document(str(file_path))

        chunks = chunk_text(
            processed["pages"],
            chunk_size=1000,
            overlap=200
        )

        if not chunks:
            raise ValueError("No readable text found in the document.")

        stored_chunks = store_document_chunks(
            db=db,
            document_id=document.id,
            chunks=chunks
        )

        document.status = "completed"

        # Record successful document upload in the audit log.
        create_audit_log(
            db=db,
            user_id=user_id,
            action="document.uploaded",
            resource_type="document",
            resource_id=document.id,
            details={
                "filename": document.filename,
                "file_type": document.file_type,
                "file_size": document.file_size,
                "total_chunks": stored_chunks,
                "workspace_id": str(workspace_id),
            }
        )

        # Save document status and audit entry together.
        db.commit()
        db.refresh(document)

        return {
            "success": True,
            "message": "Document uploaded and processed successfully.",
            "data": {
                "document_id": str(document.id),
                "filename": document.filename,
                "file_type": document.file_type,
                "file_size": document.file_size,
                "total_chunks": stored_chunks,
                "status": document.status,
            }
        }

    except HTTPException:
        if document is not None:
            db.delete(document)
            db.commit()

        if file_path.exists():
            file_path.unlink()

        raise

    except Exception as error:
        db.rollback()

        # The document row was already committed as "processing".
        # Without this, it would stay "processing" forever.
        if document_id is not None:
            _mark_processing_failed(
                db=db,
                document_id=document_id,
                user_id=user_id,
                workspace_id=workspace_id,
                filename=original_name,
                file_type=extension.lstrip("."),
                file_size=file_size,
                error=error,
            )

        logger.exception("Document processing failed.")

        if file_path.exists():
            file_path.unlink()

        raise HTTPException(
            status_code=500,
            detail="Document processing failed."
        ) from error

    finally:
        file.file.close()


@router.get("/documents")
def list_documents(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    workspace = db.get(Workspace, workspace_id)

    if workspace is None or workspace.owner_id != current_user.id:
        raise HTTPException(
            status_code=404,
            detail="Workspace not found or access denied."
        )

    documents = (
        db.query(Document)
        .filter(Document.workspace_id == workspace_id)
        .order_by(Document.created_at.desc())
        .all()
    )

    return {
        "success": True,
        "total_documents": len(documents),
        "data": [
            {
                "document_id": str(document.id),
                "filename": document.filename,
                "file_type": document.file_type,
                "file_size": document.file_size,
                "status": document.status,
                "workspace_id": str(document.workspace_id),
                "uploaded_by": str(document.uploaded_by),
            }
            for document in documents
        ]
    }