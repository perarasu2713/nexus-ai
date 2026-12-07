
from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.document_chunk import DocumentChunk
from app.services.embedding_service import (
    generate_embedding,
    EMBEDDING_DIMENSION,
)


def store_document_chunks(
    db: Session,
    document_id,
    chunks: list
) -> int:
    """
    Generate embeddings for document chunks
    and store them in the database.
    """

    if not chunks:
        raise ValueError("No document chunks provided.")

    # Verify that the parent document exists
    document = db.get(Document, document_id)

    if document is None:
        raise ValueError("Document does not exist in the database.")

    records = []

    try:
        for chunk in chunks:
            content = chunk["content"].strip()

            if not content:
                continue

            embedding = generate_embedding(content)

            if len(embedding) != EMBEDDING_DIMENSION:
                raise ValueError("Unexpected embedding dimensions.")

            record = DocumentChunk(
                document_id=document_id,
                content=content,
                chunk_index=chunk["chunk_index"],
                page_number=chunk.get("page_number"),
                embedding=embedding,
            )

            records.append(record)

        if not records:
            raise ValueError("No valid chunks available for storage.")

        db.add_all(records)
        db.commit()

        return len(records)

    except Exception:
        db.rollback()
        raise
