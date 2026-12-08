import logging
import random
from typing import Literal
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
from pydantic import BaseModel, Field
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
from app.services.llm_service import generate_json, generate_summary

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


# ---------- Quiz Lab ----------

QUIZ_TEXT_LIMIT = 7000
QUIZ_PASSAGE_LIMIT = 1200

QUIZ_SYSTEM_PROMPT = (
    "You are an expert teacher who writes multiple-choice quiz questions. "
    "Use only facts stated in the numbered passages you are given. "
    "Never invent facts. Reply with a single JSON object and nothing else."
)

DIFFICULTY_GUIDE = {
    "easy": "simple recall of clearly stated facts",
    "medium": "understanding of ideas, not just word matching",
    "hard": "careful reasoning that connects details from the passage",
}


class QuizRequest(BaseModel):
    count: int = Field(default=5, ge=3, le=10)
    difficulty: Literal["easy", "medium", "hard"] = "medium"


def _pick_quiz_passages(chunks: list) -> list:
    """Spread passages across the whole document, within the model's context."""

    max_passages = max(1, QUIZ_TEXT_LIMIT // QUIZ_PASSAGE_LIMIT)

    if len(chunks) <= max_passages:
        return chunks

    step = len(chunks) / max_passages
    return [chunks[int(i * step)] for i in range(max_passages)]


def _clean_question(raw, passages: list) -> dict | None:
    """Validate one AI question; return None if it is unusable."""

    if not isinstance(raw, dict):
        return None

    question = str(raw.get("question", "")).strip()
    options = raw.get("options")
    answer_index = raw.get("answer_index")
    explanation = str(raw.get("explanation", "")).strip()
    source = raw.get("source")

    if not question or not isinstance(options, list) or len(options) != 4:
        return None

    options = [str(option).strip() for option in options]

    if any(not option for option in options) or len(set(o.lower() for o in options)) != 4:
        return None

    try:
        answer_index = int(answer_index)
        source = int(source)
    except (TypeError, ValueError):
        return None

    if not 0 <= answer_index <= 3:
        return None

    if not 1 <= source <= len(passages):
        source = 1

    # Shuffle so the correct answer is not always in the same position.
    correct = options[answer_index]
    random.shuffle(options)

    passage = passages[source - 1]

    return {
        "question": question[:500],
        "options": [option[:300] for option in options],
        "answer_index": options.index(correct),
        "explanation": explanation[:600],
        "source": {
            "chunk_id": str(passage.id),
            "page_number": passage.page_number,
            "snippet": " ".join(passage.content.split())[:220],
        },
    }


@router.post("/documents/{document_id}/quiz")
def generate_quiz(
    document_id: UUID,
    payload: QuizRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Quiz Lab: generate multiple-choice questions from a processed document.
    Quizzes are not stored; nothing from the document goes into the audit log.
    """

    payload = payload or QuizRequest()
    user_id = current_user.id
    document = _get_workspace_document(db, document_id, user_id, "viewer")

    if document.status != "completed":
        raise HTTPException(status_code=400, detail="This document is not ready yet.")

    chunks = (
        db.query(DocumentChunk)
        .filter(DocumentChunk.document_id == document.id)
        .order_by(DocumentChunk.chunk_index.asc())
        .all()
    )

    if not chunks:
        raise HTTPException(status_code=400, detail="This document has no readable text.")

    passages = _pick_quiz_passages(chunks)

    passage_text = "\n\n".join(
        f"[{i}]{f' (page {p.page_number})' if p.page_number else ''}\n"
        f"{p.content[:QUIZ_PASSAGE_LIMIT]}"
        for i, p in enumerate(passages, start=1)
    )

    user_prompt = (
        f"PASSAGES:\n{passage_text}\n\n"
        f"Write exactly {payload.count} multiple-choice questions at "
        f"{payload.difficulty} difficulty ({DIFFICULTY_GUIDE[payload.difficulty]}).\n"
        "Rules:\n"
        "- Each question must be answerable from ONE passage; put that passage number in \"source\".\n"
        "- Exactly 4 options. Exactly one is correct. Wrong options must be plausible but clearly wrong according to the passage.\n"
        "- Spread the questions across different passages and topics. No duplicate questions.\n"
        "- \"explanation\": one short sentence saying why the correct answer is right, based on the passage.\n"
        'Return JSON exactly like: {"questions": [{"question": "...", "options": ["...", "...", "...", "..."], '
        '"answer_index": 0, "explanation": "...", "source": 1}]}'
    )

    try:
        data = generate_json(QUIZ_SYSTEM_PROMPT, user_prompt)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))

    raw_questions = data.get("questions") if isinstance(data.get("questions"), list) else []

    questions = []
    seen = set()

    for raw in raw_questions:
        cleaned = _clean_question(raw, passages)
        if cleaned and cleaned["question"].lower() not in seen:
            seen.add(cleaned["question"].lower())
            cleaned["id"] = len(questions) + 1
            questions.append(cleaned)
        if len(questions) >= payload.count:
            break

    if not questions:
        raise HTTPException(
            status_code=502,
            detail="The AI couldn't build a quiz from this document. Please try again.",
        )

    create_audit_log(
        db=db,
        user_id=user_id,
        action="document.quiz_generated",
        resource_type="document",
        resource_id=document.id,
        details={
            "workspace_id": str(document.workspace_id),
            "filename": document.filename,
            "questions": len(questions),
            "difficulty": payload.difficulty,
        },
    )
    db.commit()

    return {
        "success": True,
        "data": {
            "document_id": str(document.id),
            "filename": document.filename,
            "file_type": document.file_type,
            "difficulty": payload.difficulty,
            "questions": questions,
        },
    }
