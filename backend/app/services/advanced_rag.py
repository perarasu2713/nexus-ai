"""
Advanced RAG building blocks for Deep RAG mode and RAG X-Ray.

- expand_queries:  the local LLM rewrites the question into extra search queries
- fused_retrieve:  hybrid search for every query, merged with Reciprocal Rank Fusion
- rerank:          cross-encoder re-ranking (ms-marco-MiniLM), with a safe fallback
- verify_grounding: checks every answer sentence against the sources (embeddings)

Everything runs locally. Nothing here stores or logs question/answer text.
"""

import logging
import math
import re
import threading
from collections import defaultdict
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.document_chunk import DocumentChunk

from app.services.embedding_service import generate_embedding
from app.services.llm_service import generate_json
from app.services.retrieval_service import search_document_chunks

logger = logging.getLogger(__name__)

RERANK_MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"
RRF_K = 60
PER_QUERY_TOP_K = 8
MAX_CANDIDATES = 16
# After re-ranking, drop passages scoring below this fraction of the best one.
RELATIVE_CUTOFF = 0.15
# Parent-document expansion: documents this small are read in full.
SMALL_DOCUMENT_CHUNKS = 6
MAX_CONTEXT_CHUNKS = 10

_reranker = None
_reranker_failed = False
_reranker_lock = threading.Lock()


# ---------- 1. query expansion ----------

def expand_queries(question: str, previous_question: str | None = None, count: int = 2) -> list[str]:
    """Up to `count` alternative search queries. Returns [] if the model fails."""

    context = f"Previous question in this conversation: {previous_question}\n" if previous_question else ""

    prompt = (
        f"{context}User question: {question}\n\n"
        f"Write {count} alternative search queries that would find the passages "
        "needed to answer this question in a document collection. Use different "
        "wording and synonyms, keep each under 15 words, and make each one "
        "self-contained (resolve words like 'it' or 'that' using the previous question).\n"
        'Return JSON exactly like: {"queries": ["...", "..."]}'
    )

    try:
        data = generate_json(
            "You rewrite search queries for a document search engine. Reply with JSON only.",
            prompt,
            temperature=0.3,
        )
    except RuntimeError:
        logger.warning("Query expansion failed; continuing with the original query.")
        return []

    queries = data.get("queries") if isinstance(data.get("queries"), list) else []
    seen = {question.strip().lower()}
    cleaned = []

    for query in queries:
        text = " ".join(str(query).split())[:200]
        if len(text) >= 3 and text.lower() not in seen:
            seen.add(text.lower())
            cleaned.append(text)
        if len(cleaned) >= count:
            break

    return cleaned


# ---------- 2. multi-query hybrid retrieval + RRF ----------

def fused_retrieve(
    db: Session,
    queries: list[str],
    workspace_id: str,
    document_id=None,
) -> tuple[list[dict], int]:
    """
    Run hybrid search for each query and merge with Reciprocal Rank Fusion:
        score(chunk) = sum over queries of 1 / (RRF_K + rank)
    Returns (fused candidates, total raw hits).
    """

    fused: dict[str, dict] = {}
    raw_hits = 0

    for query in queries:
        try:
            results = search_document_chunks(
                db=db,
                query=query,
                workspace_id=workspace_id,
                document_id=document_id,
                top_k=PER_QUERY_TOP_K,
            )
        except ValueError:
            # e.g. a rewritten query with no searchable terms
            continue

        raw_hits += len(results)

        for rank, chunk in enumerate(results, start=1):
            entry = fused.setdefault(chunk["chunk_id"], {**chunk, "rrf_score": 0.0, "matched_queries": 0})
            entry["rrf_score"] += 1.0 / (RRF_K + rank)
            entry["matched_queries"] += 1
            entry["similarity_score"] = max(entry["similarity_score"], chunk["similarity_score"])
            entry["keyword_score"] = max(entry.get("keyword_score", 0.0), chunk.get("keyword_score", 0.0))

    candidates = sorted(fused.values(), key=lambda c: c["rrf_score"], reverse=True)
    return candidates[:MAX_CANDIDATES], raw_hits


# ---------- 3. cross-encoder re-ranking ----------

def _get_reranker():
    global _reranker, _reranker_failed

    if _reranker is not None or _reranker_failed:
        return _reranker

    with _reranker_lock:
        if _reranker is None and not _reranker_failed:
            try:
                from sentence_transformers import CrossEncoder

                _reranker = CrossEncoder(RERANK_MODEL)
                logger.info("Cross-encoder re-ranker loaded: %s", RERANK_MODEL)
            except Exception:
                _reranker_failed = True
                logger.exception("Could not load the re-ranker; Deep RAG will skip re-ranking.")

    return _reranker


def rerank(question: str, candidates: list[dict], top_k: int) -> tuple[list[dict], bool]:
    """
    Re-score candidates with a cross-encoder that reads question + passage together.
    Returns (top_k chunks, whether re-ranking actually ran).
    """

    model = _get_reranker()

    if model is None or not candidates:
        return candidates[:top_k], False

    try:
        logits = model.predict([(question, c["content"]) for c in candidates])
    except Exception:
        logger.exception("Re-ranking failed; using fused order.")
        return candidates[:top_k], False

    for chunk, logit in zip(candidates, logits):
        chunk["rerank_score"] = round(1.0 / (1.0 + math.exp(-float(logit))), 4)

    ranked = sorted(candidates, key=lambda c: c["rerank_score"], reverse=True)

    # Keep only passages that are genuinely relevant compared with the best one,
    # so off-topic documents never reach the LLM (always keep at least one).
    best = ranked[0]["rerank_score"]
    relevant = [c for c in ranked if c["rerank_score"] >= best * RELATIVE_CUTOFF] or ranked[:1]

    return relevant[:top_k], True


# ---------- 4. grounding verification ----------

_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+|\n+")
_MARKDOWN_NOISE = re.compile(r"^[\s>*#\-\d.)|]+|[*_`|]+|\[\d{1,2}\]")


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


_EVIDENCE_SPLIT = re.compile(r"(?<=[.!?])\s+|\n+|\s*[\u2022\u25cf\u25aa\u2023]\s*")
MAX_UNITS_PER_CHUNK = 40
MAX_UNITS_TOTAL = 200


def _evidence_units(chunks: list[dict]) -> list[tuple[int, str]]:
    """
    (chunk position, text) pieces to compare answer sentences against:
    every source sentence or bullet, each pair of neighbouring ones, and the
    whole passage as a fallback.
    """

    units: list[tuple[int, str]] = []
    seen: set[str] = set()

    def add(position: int, text: str) -> None:
        key = " ".join(text.split()).lower()
        if len(key) >= 12 and key not in seen and len(units) < MAX_UNITS_TOTAL:
            seen.add(key)
            units.append((position, text[:500]))

    for position, chunk in enumerate(chunks):
        content = chunk.get("content") or ""
        add(position, content[:1500])
        pieces = [p.strip() for p in _EVIDENCE_SPLIT.split(content) if p and p.strip()]
        added = 0
        for i, piece in enumerate(pieces):
            if added >= MAX_UNITS_PER_CHUNK:
                break
            add(position, piece)
            added += 1
            if i + 1 < len(pieces) and added < MAX_UNITS_PER_CHUNK:
                add(position, piece + " " + pieces[i + 1])
                added += 1

    return units


def verify_grounding(answer: str, chunks: list[dict]) -> dict | None:
    """
    Score how well each answer sentence is supported by the retrieved passages.
    support = best cosine similarity between the sentence and any source passage.
    """

    if not chunks or not answer.strip():
        return None

    sentences = []
    for part in _SENTENCE_SPLIT.split(answer):
        text = _MARKDOWN_NOISE.sub("", part).strip()
        if len(text) >= 25:
            sentences.append(text[:400])

    if not sentences:
        return None

    sentences = sentences[:20]

    # Compare each answer sentence with the individual sentences of the
    # sources (and pairs of neighbouring ones), not with whole passages:
    # a whole resume passage mixes many topics, which dilutes the similarity
    # and made correct answers look only ~50% supported.
    targets = _evidence_units(chunks)
    target_vectors = [generate_embedding(text) for _, text in targets]

    results = []
    for text in sentences:
        vector = generate_embedding(text)
        scores = [_cosine(vector, tv) for tv in target_vectors]
        best = max(range(len(scores)), key=lambda i: scores[i])
        support = scores[best]
        results.append({
            "text": text,
            "support": round(support, 3),
            "source": targets[best][0] + 1,
            "level": "strong" if support >= 0.55 else "partial" if support >= 0.4 else "weak",
        })

    # Map similarity to 0..1 (0.25 or less = unsupported, 0.6 or more = fully supported).
    scaled = [min(max((r["support"] - 0.25) / 0.35, 0.0), 1.0) for r in results]
    confidence = round(100 * sum(scaled) / len(scaled))

    return {
        "confidence": confidence,
        "sentences": results,
        "weak": sum(1 for r in results if r["level"] == "weak"),
    }


# ---------- 5. parent-document expansion ----------

def merge_parents(chunks: list[dict], parent_chunks: dict[str, list[dict]], max_total: int) -> list[dict]:
    """
    Replace the retrieved pieces of each small document by the whole document,
    in reading order. Documents keep the order in which retrieval ranked them;
    retrieved scores are kept for the chunks that were actually retrieved.
    """

    retrieved = {c["chunk_id"]: c for c in chunks}
    documents: list[str] = []
    for chunk in chunks:
        if chunk["document_id"] not in documents:
            documents.append(chunk["document_id"])

    merged: list[dict] = []
    seen: set[str] = set()

    for document_id in documents:
        own = [c for c in chunks if c["document_id"] == document_id]
        pieces = list(parent_chunks.get(document_id) or [])
        # Retrieved chunks are always included, even if missing from the parent list.
        pieces += [c for c in own if c["chunk_id"] not in {p["chunk_id"] for p in pieces}]
        for piece in pieces:
            if piece["chunk_id"] in seen:
                continue
            seen.add(piece["chunk_id"])
            merged.append(retrieved.get(piece["chunk_id"], piece))

    # Never drop a retrieved chunk to make room for an expanded one.
    if len(merged) > max_total:
        keep = set(retrieved)
        extra_budget = max(max_total - len(keep), 0)
        trimmed = []
        for chunk in merged:
            if chunk["chunk_id"] in keep:
                trimmed.append(chunk)
            elif extra_budget > 0:
                trimmed.append(chunk)
                extra_budget -= 1
        merged = trimmed

    return merged


def expand_to_parents(
    db: Session,
    chunks: list[dict],
    max_doc_chunks: int = SMALL_DOCUMENT_CHUNKS,
    max_total: int = MAX_CONTEXT_CHUNKS,
) -> list[dict]:
    """
    Small-to-big retrieval: if a retrieved passage belongs to a small document
    (a resume, a certificate, a one-page memo), give the LLM the whole document
    so nothing relevant is missed. The chunks already come from the
    authorized workspace, so this never widens access.
    """

    if not chunks:
        return chunks

    document_ids = list({c["document_id"] for c in chunks})
    uuids = [UUID(d) for d in document_ids]

    counts = {
        str(document_id): count
        for document_id, count in db.query(DocumentChunk.document_id, func.count(DocumentChunk.id))
        .filter(DocumentChunk.document_id.in_(uuids))
        .group_by(DocumentChunk.document_id)
        .all()
    }

    small = [d for d in document_ids if 0 < counts.get(d, 0) <= max_doc_chunks]
    if not small:
        return chunks

    rows = (
        db.query(
            DocumentChunk.id,
            DocumentChunk.document_id,
            DocumentChunk.content,
            DocumentChunk.chunk_index,
            DocumentChunk.page_number,
        )
        .filter(DocumentChunk.document_id.in_([UUID(d) for d in small]))
        .order_by(DocumentChunk.document_id, DocumentChunk.chunk_index)
        .all()
    )

    parents: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        parents[str(row.document_id)].append({
            "chunk_id": str(row.id),
            "document_id": str(row.document_id),
            "content": row.content,
            "chunk_index": row.chunk_index,
            "page_number": row.page_number,
            "similarity_score": 0.0,
            "keyword_score": 0.0,
            "expanded": True,
        })

    return merge_parents(chunks, parents, max_total)
