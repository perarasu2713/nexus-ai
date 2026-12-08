from uuid import UUID

from sqlalchemy.orm import Session

from app.models.document import Document
from app.services.retrieval_service import search_document_chunks
from app.services.llm_service import generate_answer


NO_RESULTS_ANSWER = (
    "I couldn't find relevant information in this workspace's documents "
    "to answer that. Try rephrasing the question, or upload a document "
    "that covers it."
)

SNIPPET_LENGTH = 280


def _make_snippet(content: str) -> str:
    snippet = " ".join(content.split())

    if len(snippet) > SNIPPET_LENGTH:
        snippet = snippet[:SNIPPET_LENGTH].rsplit(" ", 1)[0] + "…"

    return snippet


def retrieve_context(
    db: Session,
    question: str,
    workspace_id,
    document_id=None,
    top_k: int = 4,
    retrieval_query: str | None = None,
) -> dict:
    """
    Retrieve workspace-restricted chunks and build the numbered context.

    Returns:
        context: text for the LLM, with sources numbered [1], [2], ...
        sources: citation data for the UI (filename, page, snippet)
        retrieved_chunks: number of chunks used
    """

    if not workspace_id:
        raise ValueError("Workspace ID is required.")

    if not question or not question.strip():
        raise ValueError("Question cannot be empty.")

    chunks = search_document_chunks(
        db=db,
        query=retrieval_query or question,
        workspace_id=str(workspace_id),
        document_id=document_id,
        top_k=top_k,
    )

    return build_context(db, chunks, workspace_id)


def build_context(db: Session, chunks: list, workspace_id) -> dict:
    """
    Number the chunks [1], [2], ... for the LLM and build citation data.
    Used by both the standard and the Deep RAG pipelines.
    """

    if not chunks:
        return {"context": "", "sources": [], "retrieved_chunks": 0}

    # Look up filenames, restricted to the same workspace.
    document_ids = {UUID(chunk["document_id"]) for chunk in chunks}

    filenames = {
        str(row.id): row.filename
        for row in db.query(Document.id, Document.filename)
        .filter(
            Document.id.in_(document_ids),
            Document.workspace_id == UUID(str(workspace_id)),
        )
        .all()
    }

    context_parts = []
    sources = []

    for index, chunk in enumerate(chunks, start=1):
        filename = filenames.get(chunk["document_id"], "Unknown document")
        page = chunk["page_number"]

        label = f"{filename}, page {page}" if page is not None else filename

        context_parts.append(f"[{index}] ({label})\n{chunk['content']}")

        sources.append({
            "index": index,
            "chunk_id": chunk["chunk_id"],
            "document_id": chunk["document_id"],
            "filename": filename,
            "chunk_index": chunk["chunk_index"],
            "page_number": page,
            "similarity_score": chunk["similarity_score"],
            "snippet": _make_snippet(chunk["content"]),
        })

    return {
        "context": "\n\n".join(context_parts),
        "sources": sources,
        "retrieved_chunks": len(chunks),
    }


def ask_question(
    db: Session,
    question: str,
    workspace_id: str,
    document_id=None,
    top_k: int = 3
) -> dict:
    """
    Secure RAG workflow (non-streaming, used by POST /chat):
    1. Retrieve chunks only from the authorized workspace.
    2. Build numbered document context.
    3. Generate an answer using the local LLM.
    4. Return the answer with source references.
    """

    retrieved = retrieve_context(
        db=db,
        question=question,
        workspace_id=workspace_id,
        document_id=document_id,
        top_k=top_k,
    )

    if not retrieved["sources"]:
        return {
            "question": question,
            "answer": NO_RESULTS_ANSWER,
            "sources": [],
            "retrieved_chunks": 0,
        }

    answer = generate_answer(
        question=question,
        context=retrieved["context"],
    )

    return {
        "question": question,
        "answer": answer,
        "sources": retrieved["sources"],
        "retrieved_chunks": retrieved["retrieved_chunks"],
    }
