
from uuid import UUID

from sqlalchemy import text

from app.database import SessionLocal
from app.models.document_chunk import DocumentChunk
from app.services.embedding_service import generate_embedding

DOCUMENT_ID = UUID(
    "391dbd4a-28be-460c-8999-332f4ae96ad5"
)

QUESTION = "What does the uploaded PDF say about NEXUS AI?"


def test_retrieval():
    db = SessionLocal()

    try:
        print("\nSTEP 1: Generate query embedding")

        query_embedding = generate_embedding(QUESTION)

        print("Embedding dimensions:", len(query_embedding))

        print("\nSTEP 2: Test direct SQL retrieval")

        sql = text("""
            SELECT
                id,
                document_id,
                embedding <=> CAST(:embedding AS vector)
                    AS distance
            FROM public.document_chunks
            WHERE document_id = CAST(:document_id AS uuid)
              AND embedding IS NOT NULL
            ORDER BY distance
            LIMIT 3
        """)

        raw_results = db.execute(
            sql,
            {
                "embedding": "[" + ",".join(
                    str(value) for value in query_embedding
                ) + "]",
                "document_id": str(DOCUMENT_ID),
            }
        ).fetchall()

        print("Raw SQL results:", len(raw_results))

        for row in raw_results:
            print("Chunk:", row.id)
            print("Distance:", row.distance)

        print("\nSTEP 3: Test SQLAlchemy retrieval")

        distance = DocumentChunk.embedding.cosine_distance(
            query_embedding
        )

        orm_results = (
            db.query(DocumentChunk, distance.label("distance"))
            .filter(
                DocumentChunk.document_id == DOCUMENT_ID,
                DocumentChunk.embedding.is_not(None)
            )
            .order_by(distance)
            .limit(3)
            .all()
        )

        print("SQLAlchemy results:", len(orm_results))

        for chunk, score in orm_results:
            print("Chunk:", chunk.id)
            print("Distance:", score)

    finally:
        db.close()


if __name__ == "__main__":
    test_retrieval()
