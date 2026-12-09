"""
Conversations: saved, per-user chat history inside a workspace.

- Conversations are private to the user who created them.
- The user must still be a member of the workspace to open one.
- Answers stream over Server-Sent Events (SSE).
- The question and answer are saved only after the answer finishes,
  so a failed or cancelled answer never leaves half a reply behind.
- Audit logs never contain the question or the answer.
"""

import json
import logging
from time import perf_counter
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.conversation import Conversation
from app.models.document import Document
from app.models.message import Message
from app.models.user import User
from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member
from app.schemas.conversation import (
    ConversationCreate,
    ConversationUpdate,
    StreamMessageRequest,
)
from app.services.audit_service import create_audit_log
from app.services.llm_service import LLM_MODEL, stream_answer
from app.services.advanced_rag import (
    RERANK_MODEL,
    expand_queries,
    expand_to_parents,
    fused_retrieve,
    rerank,
    verify_grounding,
)
from app.services.rag_service import NO_RESULTS_ANSWER, build_context
from app.services.retrieval_service import search_document_chunks

logger = logging.getLogger(__name__)

router = APIRouter()

DEFAULT_TITLE = "New Conversation"
TITLE_LENGTH = 60
HISTORY_MESSAGES = 6
HISTORY_MESSAGE_LENGTH = 1500
MAX_CONVERSATIONS_LISTED = 100
FOLLOW_UP_WORDS = 6


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- helpers ----------

def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _serialize_conversation(conversation: Conversation) -> dict:
    return {
        "id": str(conversation.id),
        "title": conversation.title,
        "workspace_id": str(conversation.workspace_id),
        "created_at": _iso(conversation.created_at),
        "updated_at": _iso(conversation.updated_at),
    }


def _serialize_message(message: Message) -> dict:
    return {
        "id": str(message.id),
        "role": message.role,
        "content": message.content,
        "citations": message.citations or [],
        "trace": message.trace,
        "created_at": _iso(message.created_at),
    }


def _make_title(question: str) -> str:
    title = " ".join(question.split())

    if len(title) > TITLE_LENGTH:
        title = title[:TITLE_LENGTH].rsplit(" ", 1)[0] + "…"

    return title or DEFAULT_TITLE


def _get_own_conversation(
    db: Session,
    conversation_id: UUID,
    user_id: UUID,
) -> Conversation:
    """The conversation, if it belongs to this user and they can still see the workspace."""

    conversation = db.get(Conversation, conversation_id)

    if conversation is None or conversation.user_id != user_id:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    # 404 for outsiders, including after removal or workspace deletion.
    require_workspace_member(
        db, conversation.workspace_id, user_id, minimum_role="viewer"
    )

    return conversation


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


# ---------- conversations CRUD ----------

@router.get("/conversations")
def list_conversations(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id
    require_workspace_member(db, workspace_id, user_id, minimum_role="viewer")

    conversations = (
        db.query(Conversation)
        .filter(
            Conversation.user_id == user_id,
            Conversation.workspace_id == workspace_id,
        )
        .order_by(Conversation.updated_at.desc())
        .limit(MAX_CONVERSATIONS_LISTED)
        .all()
    )

    return {
        "success": True,
        "data": [_serialize_conversation(c) for c in conversations],
    }


@router.post("/conversations", status_code=201)
def create_conversation(
    payload: ConversationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id
    require_workspace_member(db, payload.workspace_id, user_id, minimum_role="viewer")

    title = (payload.title or "").strip() or DEFAULT_TITLE

    conversation = Conversation(
        title=title[:255],
        user_id=user_id,
        workspace_id=payload.workspace_id,
    )

    db.add(conversation)
    db.commit()
    db.refresh(conversation)

    return {"success": True, "data": _serialize_conversation(conversation)}


@router.get("/conversations/{conversation_id}")
def get_conversation(
    conversation_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conversation = _get_own_conversation(db, conversation_id, current_user.id)

    messages = (
        db.query(Message)
        .filter(Message.conversation_id == conversation.id)
        .order_by(Message.created_at.asc())
        .all()
    )

    return {
        "success": True,
        "data": {
            **_serialize_conversation(conversation),
            "messages": [_serialize_message(m) for m in messages],
        },
    }


@router.patch("/conversations/{conversation_id}")
def rename_conversation(
    conversation_id: UUID,
    payload: ConversationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conversation = _get_own_conversation(db, conversation_id, current_user.id)

    title = payload.title.strip()

    if not title:
        raise HTTPException(status_code=400, detail="Title cannot be empty.")

    conversation.title = title
    db.commit()
    db.refresh(conversation)

    return {"success": True, "data": _serialize_conversation(conversation)}


@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id
    conversation = _get_own_conversation(db, conversation_id, user_id)
    workspace_id = conversation.workspace_id

    try:
        deleted_messages = (
            db.query(Message)
            .filter(Message.conversation_id == conversation.id)
            .delete(synchronize_session=False)
        )

        db.delete(conversation)

        create_audit_log(
            db=db,
            user_id=user_id,
            action="conversation.deleted",
            resource_type="conversation",
            resource_id=conversation_id,
            details={
                "workspace_id": str(workspace_id),
                "messages_deleted": deleted_messages,
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to delete conversation %s.", conversation_id)
        raise HTTPException(status_code=500, detail="Could not delete the conversation.")

    return {"success": True, "message": "Conversation deleted."}


# ---------- streaming answers ----------

def _stage(trace: dict, key: str, label: str, status: str, started: float | None = None, detail: dict | None = None) -> str:
    """Record a pipeline stage in the trace and return it as an SSE event."""

    entry = next((s for s in trace["stages"] if s["key"] == key), None)

    if entry is None:
        entry = {"key": key, "label": label, "detail": {}}
        trace["stages"].append(entry)

    entry["status"] = status
    entry["ms"] = round((perf_counter() - started) * 1000) if started is not None else None
    if detail is not None:
        entry["detail"] = detail

    return _sse({"type": "stage", **entry})


@router.post("/conversations/{conversation_id}/messages/stream")
def stream_message(
    conversation_id: UUID,
    payload: StreamMessageRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Ask a question in a conversation and stream the answer (SSE).

    Events, one JSON object per `data:` line:
      {"type": "stage", "key": ..., "status": "running|done|skipped", ...}   (RAG X-Ray)
      {"type": "meta",  "sources": [...]}
      {"type": "token", "content": "..."}                                    (many)
      {"type": "done",  "conversation": {...}, "user_message": {...}, "assistant_message": {...}}
      {"type": "error", "detail": "..."}
    """

    user_id = current_user.id
    conversation = _get_own_conversation(db, conversation_id, user_id)
    workspace_id = conversation.workspace_id

    # Optional: restrict to one ready document in this workspace.
    document_id = payload.document_id

    if document_id is not None:
        document = (
            db.query(Document)
            .filter(
                Document.id == document_id,
                Document.workspace_id == workspace_id,
            )
            .first()
        )

        if document is None:
            raise HTTPException(status_code=404, detail="Document not found or access denied.")

        if document.status != "completed":
            raise HTTPException(status_code=400, detail="This document is not ready yet.")

    # Most recent messages first.
    recent = (
        db.query(Message)
        .filter(Message.conversation_id == conversation.id)
        .order_by(Message.created_at.desc())
        .limit(HISTORY_MESSAGES + 2)
        .all()
    )

    replace_ids: list[UUID] = []

    if payload.regenerate:
        if (
            len(recent) < 2
            or recent[0].role != "assistant"
            or recent[1].role != "user"
        ):
            raise HTTPException(status_code=400, detail="There is no answer to regenerate.")

        question = recent[1].content
        replace_ids = [recent[0].id, recent[1].id]
        recent = recent[2:]

    else:
        question = (payload.question or "").strip()

        if not question:
            raise HTTPException(status_code=400, detail="Question cannot be empty.")

    # Earlier turns, oldest first, for follow-up questions.
    history = [
        {"role": m.role, "content": m.content[:HISTORY_MESSAGE_LENGTH]}
        for m in reversed(recent[:HISTORY_MESSAGES])
    ]

    # Short follow-ups ("and the deadline?") search better with the previous question.
    previous_questions = [m["content"] for m in history if m["role"] == "user"]
    previous_question = previous_questions[-1] if previous_questions else None
    retrieval_query = question

    if previous_question and len(question.split()) < FOLLOW_UP_WORDS:
        retrieval_query = f"{previous_question} {question}"

    asked_at = datetime.now(timezone.utc)
    deep = payload.deep
    top_k = payload.top_k
    workspace_key = str(workspace_id)

    def generate():
        pipeline_start = perf_counter()
        trace: dict = {"mode": "deep" if deep else "standard", "stages": []}

        # ----- retrieval (own session: the request session may be closed while streaming)
        retrieval_db = SessionLocal()

        try:
            if deep:
                t = perf_counter()
                yield _stage(trace, "expand", "Query expansion", "running")
                extra = expand_queries(retrieval_query, previous_question)
                queries = [retrieval_query, *extra]
                yield _stage(trace, "expand", "Query expansion", "done" if extra else "skipped", t, {"queries": extra})

                t = perf_counter()
                yield _stage(trace, "retrieve", "Hybrid search + rank fusion", "running")
                candidates, hits = fused_retrieve(retrieval_db, queries, workspace_key, document_id)
                yield _stage(trace, "retrieve", "Hybrid search + rank fusion", "done", t, {
                    "queries": len(queries), "hits": hits, "candidates": len(candidates),
                })

                t = perf_counter()
                yield _stage(trace, "rerank", "Cross-encoder re-ranking", "running")
                chunks, reranked = rerank(question, candidates, top_k)
                yield _stage(trace, "rerank", "Cross-encoder re-ranking", "done" if reranked else "skipped", t, {
                    "model": RERANK_MODEL.split("/")[-1], "from": len(candidates), "kept": len(chunks),
                })

            else:
                t = perf_counter()
                yield _stage(trace, "retrieve", "Hybrid search", "running")
                chunks = search_document_chunks(
                    db=retrieval_db,
                    query=retrieval_query,
                    workspace_id=workspace_key,
                    document_id=document_id,
                    top_k=top_k,
                )
                yield _stage(trace, "retrieve", "Hybrid search", "done", t, {
                    "queries": 1, "hits": len(chunks), "candidates": len(chunks),
                })

            # Small-to-big: read small documents (resumes, memos, certificates) in full.
            retrieved_count = len(chunks)
            chunks = expand_to_parents(retrieval_db, chunks)
            trace["expanded"] = max(len(chunks) - retrieved_count, 0)

            built = build_context(retrieval_db, chunks, workspace_id)

        except Exception as error:
            logger.exception("Retrieval failed.")
            _record_stream_failure(user_id, conversation_id, workspace_id, error)
            message = str(error) if isinstance(error, ValueError) else "Searching your documents failed."
            yield _sse({"type": "error", "detail": message})
            return

        finally:
            retrieval_db.close()

        sources = built["sources"]
        context = built["context"]

        trace["chunks"] = [
            {
                "index": i,
                "filename": src["filename"],
                "page": src["page_number"],
                "vector": round(float(c.get("similarity_score") or 0), 4),
                "keyword": round(float(c.get("keyword_score") or 0), 4),
                "rerank": c.get("rerank_score"),
                "queries": c.get("matched_queries"),
            }
            for i, (src, c) in enumerate(zip(sources, chunks), start=1)
        ]

        yield _sse({"type": "meta", "sources": sources})

        # ----- generation
        if not sources:
            answer = NO_RESULTS_ANSWER
            yield _stage(trace, "generate", "Answer generation", "skipped", None, {"reason": "no relevant passages"})
            yield _sse({"type": "token", "content": answer})

        else:
            parts: list[str] = []
            t = perf_counter()
            first_token_ms = None
            yield _stage(trace, "generate", "Answer generation", "running", None, {"model": LLM_MODEL})

            try:
                for token in stream_answer(question, context, history):
                    if first_token_ms is None:
                        first_token_ms = round((perf_counter() - t) * 1000)
                    parts.append(token)
                    yield _sse({"type": "token", "content": token})

            except Exception as error:
                logger.exception("Streaming answer failed.")
                _record_stream_failure(user_id, conversation_id, workspace_id, error)

                detail = (
                    str(error)
                    if isinstance(error, RuntimeError) and "Ollama" in str(error)
                    else "Answer generation failed."
                )
                yield _sse({"type": "error", "detail": detail})
                return

            elapsed = perf_counter() - t
            answer = "".join(parts).strip() or "The model returned an empty answer."
            yield _stage(trace, "generate", "Answer generation", "done", t, {
                "model": LLM_MODEL,
                "tokens": len(parts),
                "first_token_ms": first_token_ms,
                "tokens_per_sec": round(len(parts) / elapsed, 1) if elapsed > 0 else None,
            })

        # ----- grounding verification
        if sources:
            t = perf_counter()
            yield _stage(trace, "verify", "Grounding check", "running")
            try:
                grounding = verify_grounding(answer, chunks)
            except Exception:
                logger.exception("Grounding verification failed.")
                grounding = None

            if grounding:
                trace["grounding"] = grounding
                yield _stage(trace, "verify", "Grounding check", "done", t, {
                    "confidence": grounding["confidence"],
                    "sentences": len(grounding["sentences"]),
                    "weak": grounding["weak"],
                })
            else:
                yield _stage(trace, "verify", "Grounding check", "skipped", t, {})

        trace["total_ms"] = round((perf_counter() - pipeline_start) * 1000)

        # ----- save question + answer (+ trace) together
        save_db = SessionLocal()

        try:
            saved_conversation = save_db.get(Conversation, conversation_id)

            if saved_conversation is None:
                yield _sse({"type": "error", "detail": "This conversation was deleted."})
                return

            if replace_ids:
                save_db.query(Message).filter(
                    Message.id.in_(replace_ids),
                    Message.conversation_id == conversation_id,
                ).delete(synchronize_session=False)

            answered_at = datetime.now(timezone.utc)

            user_message = Message(
                conversation_id=conversation_id,
                role="user",
                content=question,
                created_at=asked_at,
            )

            assistant_message = Message(
                conversation_id=conversation_id,
                role="assistant",
                content=answer,
                citations=sources,
                trace=trace,
                created_at=answered_at,
            )

            save_db.add_all([user_message, assistant_message])

            if saved_conversation.title == DEFAULT_TITLE:
                saved_conversation.title = _make_title(question)

            saved_conversation.updated_at = answered_at

            create_audit_log(
                db=save_db,
                user_id=user_id,
                action="chat.response_generated",
                resource_type="conversation",
                resource_id=conversation_id,
                details={
                    "workspace_id": workspace_key,
                    "document_id": str(document_id) if document_id else None,
                    "retrieved_chunks": len(sources),
                    "top_k": top_k,
                    "regenerated": payload.regenerate,
                    "mode": trace["mode"],
                    "confidence": trace.get("grounding", {}).get("confidence"),
                },
            )

            save_db.commit()

            yield _sse({
                "type": "done",
                "conversation": _serialize_conversation(saved_conversation),
                "user_message": _serialize_message(user_message),
                "assistant_message": _serialize_message(assistant_message),
            })

        except SQLAlchemyError:
            save_db.rollback()
            logger.exception("Failed to save conversation messages.")
            yield _sse({"type": "error", "detail": "The answer could not be saved."})

        finally:
            save_db.close()

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


def _record_stream_failure(
    user_id: UUID,
    conversation_id: UUID,
    workspace_id: UUID,
    error: Exception,
) -> None:
    """Record chat.request_failed. Never stores the question or error text."""

    audit_db = SessionLocal()

    try:
        create_audit_log(
            db=audit_db,
            user_id=user_id,
            action="chat.request_failed",
            resource_type="conversation",
            resource_id=conversation_id,
            details={
                "workspace_id": str(workspace_id),
                "error_type": type(error).__name__,
            },
        )
        audit_db.commit()

    except SQLAlchemyError:
        audit_db.rollback()
        logger.exception("Failed to record chat.request_failed audit event.")

    finally:
        audit_db.close()
