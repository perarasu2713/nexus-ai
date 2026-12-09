"""
Research Agent endpoint: runs the agent loop and streams every step (SSE).

Events, one JSON object per `data:` line:
  {"type": "step", "id": ..., "kind": "plan|research|reflect|write|verify",
   "label": ..., "status": "running|done|skipped", "ms": ..., "detail": {...}}
  {"type": "sources", "sources": [...]}          global citation list
  {"type": "token", "content": "..."}            report text, streamed
  {"type": "done", "report": ..., "sources": [...], "grounding": {...}, "stats": {...}}
  {"type": "error", "detail": "..."}

The goal and the report are never stored or logged; the audit log gets counts only.
"""

import json
import logging
import re
from time import perf_counter
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.document import Document
from app.models.user import User
from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member
from app.services.advanced_rag import verify_grounding
from app.services.audit_service import create_audit_log
from app.services.llm_service import stream_complete
from app.services.research_agent import (
    REPORT_SYSTEM,
    SourceRegistry,
    plan_questions,
    reflect,
    report_prompt,
    research_question,
)

logger = logging.getLogger(__name__)

router = APIRouter()

DEPTH_QUESTIONS = {"quick": 3, "thorough": 5}

# Statements about missing information are not factual claims: keep them out of the grounding score.
_NOT_A_CLAIM = re.compile(
    r"no information|no (?:specific |further |additional )?(?:details|data|evidence|mention)|"
    r"not (?:provide|available|cover|contain|mention|specified|found|described)|"
    r"do(?:es)? not (?:provide|cover|contain|mention|include)",
    re.IGNORECASE,
)


def _claims_only(report: str) -> str:
    """The report without its Gaps section and without 'no information' sentences."""

    report = re.split(r"(?im)^##\s*gaps\b", report)[0]
    sentences = re.split(r"(?<=[.!?])\s+|\n+", report)
    return "\n".join(s for s in sentences if s.strip() and not _NOT_A_CLAIM.search(s))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class ResearchRequest(BaseModel):
    workspace_id: UUID
    goal: str = Field(..., min_length=5, max_length=600)
    depth: Literal["quick", "thorough"] = "quick"
    document_id: UUID | None = None


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


def _step(step_id: str, kind: str, label: str, status: str, started: float | None = None, detail: dict | None = None) -> str:
    return _sse({
        "type": "step",
        "id": step_id,
        "kind": kind,
        "label": label,
        "status": status,
        "ms": round((perf_counter() - started) * 1000) if started is not None else None,
        "detail": detail or {},
    })


@router.post("/agent/research")
def run_research(
    payload: ResearchRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_id = current_user.id
    workspace_id = payload.workspace_id

    # Reading documents only: any workspace member may run research.
    require_workspace_member(db, workspace_id, user_id, minimum_role="viewer")

    document_id = payload.document_id
    if document_id is not None:
        document = (
            db.query(Document)
            .filter(Document.id == document_id, Document.workspace_id == workspace_id)
            .first()
        )
        if document is None:
            raise HTTPException(status_code=404, detail="Document not found or access denied.")
        if document.status != "completed":
            raise HTTPException(status_code=400, detail="This document is not ready yet.")

    goal = " ".join(payload.goal.split())
    count = DEPTH_QUESTIONS[payload.depth]

    def generate():
        pipeline_start = perf_counter()
        llm_calls = 0
        agent_db = SessionLocal()

        try:
            # 1. Plan
            t = perf_counter()
            yield _step("plan", "plan", "Planning the research", "running")
            questions = plan_questions(goal, count)
            llm_calls += 1
            yield _step("plan", "plan", "Planning the research", "done", t, {"questions": questions})

            # 2. Research each question
            registry = SourceRegistry(agent_db, workspace_id)
            findings: list[dict] = []

            def research(step_id: str, question: str, follow_up: bool = False):
                nonlocal llm_calls
                started = perf_counter()
                yield _step(step_id, "research", question, "running", None, {"question": question, "follow_up": follow_up})
                result = research_question(registry, question, document_id)
                llm_calls += 1
                findings.append({"question": question, **result})
                yield _step(step_id, "research", question, "done", started, {
                    "question": question,
                    "finding": result["finding"],
                    "sources": result["sources"],
                    "follow_up": follow_up,
                })

            for i, question in enumerate(questions, start=1):
                yield from research(f"research-{i}", question)

            # 3. Reflect: the agent decides whether to dig deeper
            t = perf_counter()
            yield _step("reflect", "reflect", "Reviewing findings for gaps", "running")
            follow_up = reflect(goal, findings)
            llm_calls += 1
            yield _step("reflect", "reflect", "Reviewing findings for gaps", "done", t, {"follow_up": follow_up})

            if follow_up:
                yield from research(f"research-{len(findings) + 1}", follow_up, follow_up=True)

            if not registry.sources:
                yield _sse({"type": "error", "detail": "No relevant information was found in this workspace's documents."})
                return

            yield _sse({"type": "sources", "sources": registry.sources})

            # 4. Write the report (streamed)
            t = perf_counter()
            yield _step("write", "write", "Writing the report", "running")
            parts: list[str] = []
            for token in stream_complete(REPORT_SYSTEM, report_prompt(goal, findings, registry), max_tokens=1100, temperature=0.15):
                parts.append(token)
                yield _sse({"type": "token", "content": token})
            llm_calls += 1
            report = "".join(parts).strip()
            elapsed = perf_counter() - t
            yield _step("write", "write", "Writing the report", "done", t, {
                "tokens": len(parts),
                "tokens_per_sec": round(len(parts) / elapsed, 1) if elapsed > 0 else None,
            })

            # 5. Verify grounding of the whole report
            t = perf_counter()
            yield _step("verify", "verify", "Verifying the report against sources", "running")
            try:
                grounding = verify_grounding(_claims_only(report), registry.chunks)
            except Exception:
                logger.exception("Report grounding check failed.")
                grounding = None
            yield _step(
                "verify", "verify", "Verifying the report against sources",
                "done" if grounding else "skipped", t,
                {"confidence": grounding["confidence"], "weak": grounding["weak"]} if grounding else {},
            )

            stats = {
                "total_ms": round((perf_counter() - pipeline_start) * 1000),
                "llm_calls": llm_calls,
                "questions": len(findings),
                "sources": len(registry.sources),
                "documents": len({s["document_id"] for s in registry.sources}),
            }

            create_audit_log(
                db=agent_db,
                user_id=user_id,
                action="agent.research_completed",
                resource_type="workspace",
                resource_id=workspace_id,
                details={
                    "workspace_id": str(workspace_id),
                    "depth": payload.depth,
                    "questions": stats["questions"],
                    "sources": stats["sources"],
                    "llm_calls": llm_calls,
                    "confidence": grounding["confidence"] if grounding else None,
                },
            )
            agent_db.commit()

            yield _sse({
                "type": "done",
                "report": report,
                "sources": registry.sources,
                "grounding": grounding,
                "stats": stats,
            })

        except Exception as error:
            agent_db.rollback()
            logger.exception("Research agent failed.")
            message = (
                str(error)
                if isinstance(error, RuntimeError) and "Ollama" in str(error)
                else "The research agent stopped unexpectedly. Please try again."
            )
            yield _sse({"type": "error", "detail": message})

        finally:
            agent_db.close()

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
