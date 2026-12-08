"""
Knowledge Galaxy: the workspace's passages as stars in 3-D "meaning space".

- Every chunk's 384-d embedding is projected to 3-D with PCA (numpy SVD).
- k-means on the normalized embeddings finds topic clusters ("nebulae").
- Each cluster is named with its most distinctive words (TF-IDF style).
- /galaxy/probe embeds a question and places it in the same space, together
  with its nearest passages, so users can watch semantic search happen.

Read-only. Workspace-scoped. Questions sent to the probe are never stored.
"""

import math
import re
from collections import Counter
from uuid import UUID

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.document import Document
from app.models.document_chunk import DocumentChunk
from app.models.user import User
from app.core.security import get_current_user
from app.core.workspace_access import require_workspace_member
from app.services.embedding_service import generate_embedding

router = APIRouter()

MAX_POINTS = 2000
SNIPPET_LENGTH = 180

STOPWORDS = set(
    """
    about above after again against also among another because been before being
    below between both could does doing down during each either every from further
    have having here hers herself himself however into itself just like made make
    many more most much must myself never only other ought ours ourselves over same
    should some such than that their theirs them themselves then there these they
    this those through under until upon very what when where which while whom whose
    will with within without would your yours yourself yourselves using used uses
    based also well into page within across along include includes including
    """.split()
)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- math helpers ----------

def _normalize(matrix: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    return matrix / np.where(norms == 0, 1, norms)


def _pca(vectors: np.ndarray):
    """Project to 3-D. Returns (coords, mean, components, scale, variance ratios)."""

    mean = vectors.mean(axis=0)
    centered = vectors - mean

    _, singular, vt = np.linalg.svd(centered, full_matrices=False)
    components = np.zeros((3, vectors.shape[1]), dtype=np.float64)
    count = min(3, vt.shape[0])
    components[:count] = vt[:count]

    # Deterministic orientation: largest coefficient of each axis is positive.
    for i in range(count):
        if components[i, np.argmax(np.abs(components[i]))] < 0:
            components[i] *= -1

    coords = centered @ components.T
    scale = float(np.abs(coords).max()) or 1.0

    energy = singular**2
    total = float(energy.sum()) or 1.0
    variance = [round(float(e / total), 4) for e in energy[:3]]

    return coords / scale, mean, components, scale, variance


def _kmeans(vectors: np.ndarray, k: int, iterations: int = 30, seed: int = 7) -> np.ndarray:
    """Spherical k-means (cosine) with k-means++ seeding. Returns labels."""

    rng = np.random.default_rng(seed)
    centers = [vectors[rng.integers(len(vectors))]]

    for _ in range(1, k):
        distance = np.clip(1 - np.max(vectors @ np.array(centers).T, axis=1), 0, None)
        weights = distance**2
        if weights.sum() == 0:
            break
        centers.append(vectors[rng.choice(len(vectors), p=weights / weights.sum())])

    centers = np.array(centers)
    labels = np.zeros(len(vectors), dtype=int)

    for _ in range(iterations):
        labels = np.argmax(vectors @ centers.T, axis=1)
        updated = np.array([
            vectors[labels == j].mean(axis=0) if np.any(labels == j) else centers[j]
            for j in range(len(centers))
        ])
        updated = _normalize(updated)
        if np.allclose(updated, centers, atol=1e-6):
            break
        centers = updated

    return labels


def _cluster_names(texts: list[str], labels: np.ndarray) -> dict[int, str]:
    """Name each cluster with its 3 most distinctive words."""

    tokenized = [set(re.findall(r"[a-z][a-z+#.\-]{3,}", t.lower())) - STOPWORDS for t in texts]
    document_frequency = Counter(word for words in tokenized for word in words)
    total = len(texts)
    names = {}

    for cluster in sorted(set(labels.tolist())):
        members = [tokenized[i] for i in range(total) if labels[i] == cluster]
        counts = Counter(word for words in members for word in words)
        scored = sorted(
            counts.items(),
            key=lambda item: item[1] * math.log(1 + total / document_frequency[item[0]]),
            reverse=True,
        )
        top = [word.strip(".-") for word, _ in scored[:3]]
        names[cluster] = " · ".join(top) if top else f"Topic {cluster + 1}"

    return names


def _load_space(db: Session, workspace_id: UUID):
    rows = (
        db.query(
            DocumentChunk.id,
            DocumentChunk.document_id,
            DocumentChunk.content,
            DocumentChunk.page_number,
            DocumentChunk.chunk_index,
            DocumentChunk.embedding,
            Document.filename,
            Document.file_type,
        )
        .join(Document, Document.id == DocumentChunk.document_id)
        .filter(
            Document.workspace_id == workspace_id,
            Document.status == "completed",
            DocumentChunk.embedding.isnot(None),
        )
        .order_by(Document.created_at.asc(), DocumentChunk.chunk_index.asc())
        .limit(MAX_POINTS)
        .all()
    )

    if not rows:
        return rows, None

    vectors = _normalize(np.array([np.asarray(r.embedding, dtype=np.float64) for r in rows]))
    return rows, vectors


# ---------- endpoints ----------

@router.get("/galaxy")
def get_galaxy(
    workspace_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, workspace_id, current_user.id, minimum_role="viewer")

    rows, vectors = _load_space(db, workspace_id)

    if not rows:
        return {"success": True, "data": {"points": [], "clusters": [], "documents": [], "stats": {"points": 0}}}

    coords, _, _, _, variance = _pca(vectors)

    n = len(rows)
    k = 1 if n < 6 else max(2, min(8, round(math.sqrt(n / 3))))
    labels = _kmeans(vectors, k) if k > 1 else np.zeros(n, dtype=int)
    names = _cluster_names([r.content for r in rows], labels)

    # Stable document colours by first appearance.
    documents: dict[str, dict] = {}
    for r in rows:
        key = str(r.document_id)
        if key not in documents:
            documents[key] = {
                "document_id": key,
                "filename": r.filename,
                "file_type": r.file_type,
                "color": len(documents),
                "points": 0,
            }
        documents[key]["points"] += 1

    clusters = []
    for cluster in sorted(set(labels.tolist())):
        members = coords[labels == cluster]
        center = members.mean(axis=0)
        clusters.append({
            "id": int(cluster),
            "label": names[cluster],
            "size": int(len(members)),
            "x": round(float(center[0]), 4),
            "y": round(float(center[1]), 4),
            "z": round(float(center[2]), 4),
        })

    points = [
        {
            "id": str(r.id),
            "document_id": str(r.document_id),
            "cluster": int(labels[i]),
            "x": round(float(coords[i, 0]), 4),
            "y": round(float(coords[i, 1]), 4),
            "z": round(float(coords[i, 2]), 4),
            "page": r.page_number,
            "chunk_index": r.chunk_index,
            "snippet": " ".join(r.content.split())[:SNIPPET_LENGTH],
        }
        for i, r in enumerate(rows)
    ]

    return {
        "success": True,
        "data": {
            "points": points,
            "clusters": clusters,
            "documents": list(documents.values()),
            "stats": {
                "points": n,
                "documents": len(documents),
                "clusters": len(clusters),
                "dimensions": int(vectors.shape[1]),
                "variance": variance,
                "truncated": n >= MAX_POINTS,
            },
        },
    }


class ProbeRequest(BaseModel):
    workspace_id: UUID
    query: str = Field(..., min_length=1, max_length=500)
    top_k: int = Field(default=6, ge=1, le=12)


@router.post("/galaxy/probe")
def probe_galaxy(
    payload: ProbeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Place a question in the galaxy and return its nearest passages."""

    require_workspace_member(db, payload.workspace_id, current_user.id, minimum_role="viewer")

    query = payload.query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Query cannot be empty.")

    rows, vectors = _load_space(db, payload.workspace_id)

    if not rows:
        raise HTTPException(status_code=400, detail="This workspace has no processed documents yet.")

    _, mean, components, scale, _ = _pca(vectors)

    query_vector = np.asarray(generate_embedding(query), dtype=np.float64)
    query_vector = query_vector / (np.linalg.norm(query_vector) or 1)

    position = ((query_vector - mean) @ components.T) / scale
    similarity = vectors @ query_vector
    nearest = np.argsort(-similarity)[: payload.top_k]

    return {
        "success": True,
        "data": {
            "x": round(float(position[0]), 4),
            "y": round(float(position[1]), 4),
            "z": round(float(position[2]), 4),
            "matches": [
                {"id": str(rows[i].id), "similarity": round(float(similarity[i]), 4)}
                for i in nearest
            ],
        },
    }
