
from sqlalchemy.orm import Session

from app.services.retrieval_service import search_document_chunks
from app.services.llm_service import generate_answer


def ask_question(
    db: Session,
    question: str,
    workspace_id: str,
    document_id=None,
    top_k: int = 3
) -> dict:
    """
    Secure RAG workflow:
    1. Require an authorized workspace.
    2. Retrieve chunks only from that workspace.
    3. Build document context.
    4. Generate an answer using the local LLM.
    5. Return the answer with source references.
    """

    if not workspace_id:
        raise ValueError("Workspace ID is required.")

    if not question or not question.strip():
        raise ValueError("Question cannot be empty.")

    # Step 1: Retrieve workspace-restricted chunks
    retrieved_chunks = search_document_chunks(
        db=db,
        query=question,
        workspace_id=str(workspace_id),
        document_id=document_id,
        top_k=top_k
    )

    if not retrieved_chunks:
        return {
            "question": question,
            "answer": (
                "I couldn't find relevant information "
                "in your workspace documents to answer "
                "this question."
            ),
            "sources": [],
            "retrieved_chunks": 0
        }

    # Step 2: Build context
    context_parts = []

    for index, chunk in enumerate(retrieved_chunks, start=1):
        page = chunk["page_number"]

        source_label = (
            f"Page {page}" if page is not None
            else "Page number unavailable"
        )

        context_parts.append(
            f"[Source {index} | {source_label}]\n"
            f"{chunk['content']}"
        )

    context = "\n\n".join(context_parts)

    # Step 3: Generate answer using Ollama
    answer = generate_answer(
        question=question,
        context=context
    )

    # Step 4: Prepare source references
    sources = [
        {
            "chunk_id": chunk["chunk_id"],
            "document_id": chunk["document_id"],
            "chunk_index": chunk["chunk_index"],
            "page_number": chunk["page_number"],
            "similarity_score": chunk["similarity_score"]
        }
        for chunk in retrieved_chunks
    ]

    return {
        "question": question,
        "answer": answer,
        "sources": sources,
        "retrieved_chunks": len(retrieved_chunks)
    }
