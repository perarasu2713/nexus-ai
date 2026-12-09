"""
NEXUS Extraction Studio: turn documents into a verified, cited table.

For every document the user picks:
    evidence  -> small documents are read in full; larger ones contribute the
                 passages that best match the requested fields (hybrid search
                 fused across one query per field)
    extract   -> ONE local LLM call in JSON mode fills every field, citing the
                 numbered passage each value comes from
    verify    -> deterministic check, no AI: the value must actually appear in
                 the cited passage (or another passage of the same document,
                 in which case the citation is corrected). Each cell is marked
                 verified, check or missing.

Nothing is stored: values are streamed to the browser only. Logs and the
audit trail never contain field values or document text.
"""

import logging
import re
import unicodedata
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.document_chunk import DocumentChunk
from app.services.advanced_rag import fused_retrieve
from app.services.llm_service import generate_json

logger = logging.getLogger(__name__)

# Documents with at most this many chunks are read in full.
FULL_READ_CHUNKS = 8
# Larger documents: how many best-matching passages are read.
PASSAGES_PER_DOCUMENT = 8
# Character budget for one document's evidence (fits the 8192-token context).
EVIDENCE_CHARS = 9000
PASSAGE_CHARS = 1400
MAX_VALUE_CHARS = 400
SNIPPET_CHARS = 240

EXTRACT_SYSTEM = (
    "You are NEXUS Extraction Studio, a precise data-entry specialist. You copy facts "
    "from the numbered sources into JSON. You never guess, never use outside knowledge "
    "and never invent values. Reply with JSON only."
)

_EMPTY_VALUES = {
    "", "-", "--", "n/a", "na", "none", "null", "nil", "unknown", "not found",
    "not available", "not mentioned", "not specified", "not stated", "not provided",
    "no information", "no information found", "...", "\u2026",
}

# Numbers stay whole ("8.17", "12,400") so an invented "9.5" never matches "8.17";
# everything else is compared word by word.
_TOKEN = re.compile(r"\d+(?:[.,]\d+)*|[a-z0-9]+")
_DASHES = re.compile(r"[\u2010-\u2015\u2212\u00ad]")


# ---------- evidence ----------

def _chunk_dict(row) -> dict:
    return {
        "chunk_id": str(row.id),
        "document_id": str(row.document_id),
        "content": row.content or "",
        "chunk_index": row.chunk_index,
        "page_number": row.page_number,
    }


def collect_evidence(db: Session, workspace_id: UUID, document_id: UUID, fields: list[dict]) -> list[dict]:
    """The passages of one document the model will read, in document order."""

    total = (
        db.query(DocumentChunk.id)
        .filter(DocumentChunk.document_id == document_id)
        .count()
    )
    if total == 0:
        return []

    if total <= FULL_READ_CHUNKS:
        rows = (
            db.query(
                DocumentChunk.id,
                DocumentChunk.document_id,
                DocumentChunk.content,
                DocumentChunk.chunk_index,
                DocumentChunk.page_number,
            )
            .filter(DocumentChunk.document_id == document_id)
            .order_by(DocumentChunk.chunk_index.asc())
            .all()
        )
        chunks = [_chunk_dict(r) for r in rows]
    else:
        queries = [
            f"{f['name']} {f.get('hint') or ''}".strip()
            for f in fields
        ]
        candidates, _ = fused_retrieve(db, queries, str(workspace_id), document_id)
        chunks = [
            {
                "chunk_id": c["chunk_id"],
                "document_id": c["document_id"],
                "content": c.get("content") or "",
                "chunk_index": c.get("chunk_index"),
                "page_number": c.get("page_number"),
            }
            for c in candidates
            if str(c.get("document_id")) == str(document_id)
        ][:PASSAGES_PER_DOCUMENT]
        chunks.sort(key=lambda c: (c["chunk_index"] is None, c["chunk_index"] or 0))

    # Keep within the context budget.
    budget, kept = EVIDENCE_CHARS, []
    for chunk in chunks:
        if budget <= 200:
            break
        text = chunk["content"][: min(PASSAGE_CHARS, budget)]
        kept.append({**chunk, "content": text})
        budget -= len(text)
    return kept


# ---------- extraction ----------

def build_prompt(fields: list[dict], chunks: list[dict]) -> str:
    numbered = "\n\n".join(f"[{i}]\n{c['content']}" for i, c in enumerate(chunks, start=1))
    field_lines = "\n".join(
        f'- "{f["name"]}"' + (f": {f['hint']}" if f.get("hint") else "")
        for f in fields
    )
    example = ", ".join(f'"{f["name"]}": {{"value": "...", "source": 1}}' for f in fields[:2])

    return (
        f"SOURCES (all from ONE document):\n{numbered}\n\n"
        f"FIELDS TO FILL:\n{field_lines}\n\n"
        "RULES:\n"
        "- Fill every field using ONLY these sources. Copy names, numbers, dates, emails and "
        "amounts exactly as written.\n"
        "- Keep values short. For several items (skills, parties, certifications) join them "
        "with '; '.\n"
        "- \"source\" is the number of the passage the value comes from.\n"
        "- If a field is not in the sources, use value \"\" and source 0. Never guess.\n\n"
        f'Return JSON exactly like: {{"fields": {{{example}, ...}}}}'
    )


def _normalize_value(raw) -> str:
    if raw is None:
        return ""
    if isinstance(raw, dict):
        raw = raw.get("value", "")
    if isinstance(raw, (list, tuple)):
        raw = "; ".join(_normalize_value(item) for item in raw if _normalize_value(item))
    text = " ".join(str(raw).split()).strip().strip('"').strip()
    if text.lower().rstrip(".") in _EMPTY_VALUES:
        return ""
    return text[:MAX_VALUE_CHARS]


def _source_number(raw) -> int:
    if isinstance(raw, dict):
        raw = raw.get("source", 0)
    if isinstance(raw, list) and raw:
        raw = raw[0]
    try:
        return int(str(raw).strip().strip("[]"))
    except (TypeError, ValueError):
        return 0


def parse_extraction(data: dict, fields: list[dict]) -> dict[str, tuple[str, int]]:
    """Field name -> (value, source number). Tolerates the shapes small models produce."""

    block = data.get("fields") if isinstance(data.get("fields"), dict) else data
    lookup = {str(k).strip().lower(): v for k, v in block.items()} if isinstance(block, dict) else {}

    out: dict[str, tuple[str, int]] = {}
    for field in fields:
        raw = lookup.get(field["name"].strip().lower())
        if raw is None:
            out[field["name"]] = ("", 0)
        elif isinstance(raw, dict):
            out[field["name"]] = (_normalize_value(raw.get("value")), _source_number(raw))
        else:
            out[field["name"]] = (_normalize_value(raw), 0)
    return out


# ---------- verification (deterministic) ----------

def _canon(text: str) -> str:
    """Lower-case, Unicode-normalised text with one kind of hyphen and single spaces."""

    text = unicodedata.normalize("NFKC", text or "")
    text = _DASHES.sub("-", text).lower()
    text = re.sub(r"\s*-\s*", "-", text)
    return " ".join(text.split())


def _tokens(text: str) -> list[str]:
    return [t for t in _TOKEN.findall(_canon(text)) if len(t) >= 2 or t.isdigit()]


def support_score(value: str, passage: str) -> float:
    """
    Share of the value's words that appear in the passage (0..1).
    An exact (case/space-insensitive) substring match scores 1.0, and every
    number in the value must appear in the passage, or the score is capped.
    """

    if not value:
        return 0.0
    v, p = _canon(value), _canon(passage)
    if v in p:
        return 1.0
    # Lists ("A; B; C"): every item found as written also counts as exact.
    items = [i.strip() for i in re.split(r"\s*[;|]\s*", v) if i.strip()]
    if len(items) > 1 and all(i in p for i in items):
        return 1.0

    value_tokens = _tokens(value)
    if not value_tokens:
        return 0.0
    passage_tokens = set(_tokens(passage))
    hit = sum(1 for t in value_tokens if t in passage_tokens)
    score = hit / len(value_tokens)

    numbers = [t for t in value_tokens if any(ch.isdigit() for ch in t)]
    if numbers and not all(n in passage_tokens for n in numbers):
        score = min(score, 0.5)
    return score


def _snippet(value: str, passage: str) -> str:
    text = " ".join(passage.split())
    first = next((t for t in _tokens(value) if len(t) >= 3), "")
    position = text.lower().find(first) if first else -1
    start = max(0, position - 60) if position >= 0 else 0
    piece = text[start:start + SNIPPET_CHARS]
    return ("…" if start > 0 else "") + piece + ("…" if start + SNIPPET_CHARS < len(text) else "")


def verify_cell(value: str, source: int, chunks: list[dict]) -> tuple[str, int | None, float]:
    """
    Returns (status, chunk position or None, score).
    status: "verified" (found in the cited/located passage), "check" (could not
    be confirmed word for word) or "missing" (no value).
    """

    if not value:
        return "missing", None, 0.0

    cited = source - 1 if 1 <= source <= len(chunks) else None
    if cited is not None:
        score = support_score(value, chunks[cited]["content"])
        if score >= 0.8:
            return "verified", cited, score

    # The model may cite the wrong passage: look through the whole document.
    best, best_score = cited, -1.0
    for position, chunk in enumerate(chunks):
        score = support_score(value, chunk["content"])
        if score > best_score:
            best, best_score = position, score

    if best_score >= 0.8:
        return "verified", best, best_score
    # Unconfirmed: point at the best partial match, else at what the model cited.
    return "check", best if best_score >= 0.3 else cited, max(best_score, 0.0)


# ---------- one document ----------

def extract_document(
    db: Session,
    workspace_id: UUID,
    document: dict,
    fields: list[dict],
) -> dict:
    """Extract and verify every field for one document. Returns a row."""

    chunks = collect_evidence(db, workspace_id, UUID(document["document_id"]), fields)
    if not chunks:
        return {
            "cells": {
                f["name"]: {"value": "", "status": "missing", "citation": None, "score": 0.0}
                for f in fields
            },
            "passages": 0,
        }

    data = generate_json(EXTRACT_SYSTEM, build_prompt(fields, chunks), temperature=0.0)
    parsed = parse_extraction(data, fields)

    cells = {}
    for field in fields:
        value, source = parsed[field["name"]]
        status, position, score = verify_cell(value, source, chunks)
        citation = None
        if position is not None:
            chunk = chunks[position]
            citation = {
                "index": position + 1,
                "chunk_id": chunk["chunk_id"],
                "document_id": chunk["document_id"],
                "filename": document["filename"],
                "chunk_index": chunk["chunk_index"],
                "page_number": chunk["page_number"],
                "similarity_score": round(score, 3),
                "snippet": _snippet(value, chunk["content"]),
            }
        cells[field["name"]] = {
            "value": value,
            "status": status,
            "citation": citation,
            "score": round(score, 3),
        }

    return {"cells": cells, "passages": len(chunks)}
