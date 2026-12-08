import logging
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.document import Document
from app.models.document_chunk import DocumentChunk
from app.models.user import User
from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member
from app.services.document_processor import process_document
from app.services.text_chunker import chunk_text
from app.services.embedding_storage_service import store_document_chunks
from app.services.audit_service import create_audit_log
from app.services.llm_service import generate_summary

logger = logging.getLogger(__name__)

router = APIRouter()

UPLOAD_DIR = Path(__file__).resolve().parents[2] / "storage" / "uploads"
MAX_FILE_SIZE = 10 * 1024 * 1024

ALLOWED_EXTENSIONS = {".pdf", ".docx"}

MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

# How much document text the summary model reads (fits its context window).
SUMMARY_TEXT_LIMIT = 9000


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _serialize_document(document: Document, chunk_count: int = 0) -> dict:
    return {
        "document_id": str(document.id),
        "filename": document.filename,
        "file_type": document.file_type,
        "file_size": document.file_size,
        "status": document.status,
        "workspace_id": str(document.workspace_id),
        "uploaded_by": str(document.uploaded_by) if document.uploaded_by else None,
        "chunk_count": chunk_count,
        "created_at": document.created_at.isoformat() if document.created_at else None,
        "updated_at": document.updated_at.isoformat() if document.updated_at else None,
    }


def _get_workspace_document(
    db: Session,
    document_id: UUID,
    user_id: UUID,
    minimum_role: str,
) -> Document:
    """The document, if the user has at least minimum_role in its workspace."""

    document = db.get(Document, document_id)

    if document is None:
        raise HTTPException(status_code=404, detail="Document not found.")

    # 404 for outsiders, 403 if the role is too low.
    require_workspace_member(db, document.workspace_id, user_id, minimum_role=minimum_role)

    return document


def _stored_file(document: Document) -> Path | None:
    """The document's file, only if it is inside the uploads folder."""

    path = Path(document.storage_path).resolve()

    if UPLOAD_DIR.resolve() not in path.parents:
        logger.warning("Document %s has a storage path outside uploads.", document.id)
        return None

    return path if path.is_file() else None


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


def process_document_task(
    document_id: UUID,
    user_id: UUID,
    workspace_id: UUID,
    file_path: str,
    filename: str,
    file_type: str,
    file_size: int,
) -> None:
    """
    Runs after the upload response is sent: extract text, chunk,
    embed and store. Uses its own database session.
    """

    db = SessionLocal()

    try:
        processed = process_document(file_path)

        chunks = chunk_text(
            processed["pages"],
            chunk_size=1000,
            overlap=200
        )

        if not chunks:
            raise ValueError("No readable text found in the document.")

        document = db.get(Document, document_id)

        if document is None:
            # Deleted while processing: nothing to do.
            return

        stored_chunks = store_document_chunks(
            db=db,
            document_id=document_id,
            chunks=chunks
        )

        document = db.get(Document, document_id)
        document.status = "completed"

        create_audit_log(
            db=db,
            user_id=user_id,
            action="document.processed",
            resource_type="document",
            resource_id=document_id,
            details={
                "filename": filename,
                "total_chunks": stored_chunks,
                "workspace_id": str(workspace_id),
            },
        )

        db.commit()

        logger.info("Document %s processed: %s chunks.", document_id, stored_chunks)

    except Exception as error:
        db.rollback()
        logger.exception("Document processing failed for %s.", document_id)

        _mark_processing_failed(
            db=db,
            document_id=document_id,
            user_id=user_id,
            workspace_id=workspace_id,
            filename=filename,
            file_type=file_type,
            file_size=file_size,
            error=error,
        )

    finally:
        db.close()


@router.post("/documents/upload", status_code=202)
def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    workspace_id: UUID = Form(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Save the file and return immediately with status "processing".
    Text extraction and embedding run in the background;
    poll GET /documents to see the status change to
    "completed" or "failed".
    """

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

    # Captured once, so error handling never depends on expired ORM objects.
    user_id = current_user.id

    # Uploading changes the knowledge base: editors and above.
    require_workspace_member(db, workspace_id, user_id, minimum_role="editor")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    stored_name = f"{uuid4()}{extension}"
    file_path = UPLOAD_DIR / stored_name
    file_size = 0
    file_type = extension.lstrip(".")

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
            file_type=file_type,
            file_size=file_size,
            storage_path=str(file_path),
            status="processing",
            workspace_id=workspace_id,
            uploaded_by=user_id,
        )

        db.add(document)
        db.flush()

        create_audit_log(
            db=db,
            user_id=user_id,
            action="document.uploaded",
            resource_type="document",
            resource_id=document.id,
            details={
                "filename": original_name,
                "file_type": file_type,
                "file_size": file_size,
                "workspace_id": str(workspace_id),
            }
        )

        db.commit()
        db.refresh(document)

    except HTTPException:
        db.rollback()

        if file_path.exists():
            file_path.unlink()

        raise

    except Exception as error:
        db.rollback()
        logger.exception("Document upload failed.")

        if file_path.exists():
            file_path.unlink()

        raise HTTPException(
            status_code=500,
            detail="Document upload failed."
        ) from error

    finally:
        file.file.close()

    background_tasks.add_task(
        process_document_task,
        document_id=document.id,
        user_id=user_id,
        workspace_id=workspace_id,
        file_path=str(file_path),
        filename=original_name,
        file_type=file_type,
        file_size=file_size,
    )

    return {
        "success": True,
        "message": "Document uploaded. Processing has started.",
        "data": _serialize_document(document),
    }


@router.get("/documents")
def list_documents(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Any member may see the workspace's documents.
    require_workspace_member(db, workspace_id, current_user.id, minimum_role="viewer")

    documents = (
        db.query(Document)
        .filter(Document.workspace_id == workspace_id)
        .order_by(Document.created_at.desc())
        .all()
    )

    chunk_counts = dict(
        db.query(DocumentChunk.document_id, func.count(DocumentChunk.id))
        .join(Document, Document.id == DocumentChunk.document_id)
        .filter(Document.workspace_id == workspace_id)
        .group_by(DocumentChunk.document_id)
        .all()
    )

    return {
        "success": True,
        "total_documents": len(documents),
        "data": [
            _serialize_document(document, chunk_counts.get(document.id, 0))
            for document in documents
        ]
    }


@router.get("/documents/{document_id}/download")
def download_document(
    document_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = _get_workspace_document(db, document_id, current_user.id, "viewer")

    path = _stored_file(document)

    if path is None:
        raise HTTPException(status_code=404, detail="The file is no longer available.")

    return FileResponse(
        path,
        media_type=MEDIA_TYPES.get(document.file_type, "application/octet-stream"),
        filename=document.filename,
    )


@router.get("/documents/{document_id}/chunks/{chunk_id}")
def get_document_chunk(
    document_id: UUID,
    chunk_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Full text of one cited chunk, for Source Lens highlighting.
    Same access rule as reading the document: any workspace member.
    """

    document = _get_workspace_document(db, document_id, current_user.id, "viewer")

    chunk = (
        db.query(DocumentChunk)
        .filter(
            DocumentChunk.id == chunk_id,
            DocumentChunk.document_id == document.id,
        )
        .first()
    )

    if chunk is None:
        raise HTTPException(status_code=404, detail="Passage not found.")

    return {
        "success": True,
        "data": {
            "chunk_id": str(chunk.id),
            "document_id": str(document.id),
            "filename": document.filename,
            "file_type": document.file_type,
            "chunk_index": chunk.chunk_index,
            "page_number": chunk.page_number,
            "content": chunk.content,
        },
    }


@router.delete("/documents/{document_id}")
def delete_document(
    document_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id

    # Removing knowledge: editors and above.
    document = _get_workspace_document(db, document_id, user_id, "editor")

    if document.status == "processing":
        raise HTTPException(
            status_code=409,
            detail="This document is still processing. Try again in a moment."
        )

    path = _stored_file(document)
    filename = document.filename
    workspace_id = document.workspace_id

    try:
        deleted_chunks = (
            db.query(DocumentChunk)
            .filter(DocumentChunk.document_id == document.id)
            .delete(synchronize_session=False)
        )

        db.delete(document)

        create_audit_log(
            db=db,
            user_id=user_id,
            action="document.deleted",
            resource_type="document",
            resource_id=document_id,
            details={
                "filename": filename,
                "chunks_deleted": deleted_chunks,
                "workspace_id": str(workspace_id),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to delete document %s.", document_id)
        raise HTTPException(status_code=500, detail="Could not delete the document.")

    # Remove the file only after the database change is saved.
    if path is not None:
        try:
            path.unlink()
        except OSError:
            logger.warning("Could not remove the file for document %s.", document_id)

    return {"success": True, "message": "Document deleted."}


@router.post("/documents/{document_id}/summary")
def summarize_document(
    document_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """One-click AI summary of a processed document (overview + key points)."""

    user_id = current_user.id
    document = _get_workspace_document(db, document_id, user_id, "viewer")

    if document.status != "completed":
        raise HTTPException(status_code=400, detail="This document is not ready yet.")

    chunks = (
        db.query(DocumentChunk.content)
        .filter(DocumentChunk.document_id == document.id)
        .order_by(DocumentChunk.chunk_index.asc())
        .all()
    )

    if not chunks:
        raise HTTPException(status_code=400, detail="This document has no readable text.")

    contents = [row.content for row in chunks]
    total_length = sum(len(text) for text in contents)
    partial = total_length > SUMMARY_TEXT_LIMIT

    if partial:
        # Spread the sample across the whole document, not just its start.
        per_chunk = max(1, SUMMARY_TEXT_LIMIT // 1000)
        step = len(contents) / per_chunk
        contents = [contents[int(i * step)] for i in range(per_chunk)]

    document_text = "\n\n".join(contents)[:SUMMARY_TEXT_LIMIT]

    try:
        summary = generate_summary(document_text)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))

    create_audit_log(
        db=db,
        user_id=user_id,
        action="document.summarized",
        resource_type="document",
        resource_id=document.id,
        details={"workspace_id": str(document.workspace_id), "partial": partial},
    )
    db.commit()

    return {
        "success": True,
        "data": {
            "document_id": str(document.id),
            "filename": document.filename,
            "summary": summary,
            "partial": partial,
        },
    }
