
from sqlalchemy import text

from app.database import engine
from app.services.embedding_service import generate_embedding

DOCUMENT_ID = "391dbd4a-28be-460c-8899-332f4ae96ad5"

question = "What does the uploaded PDF say about NEXUS AI?"

embedding = generate_embedding(question)

vector_string = "[" + ",".join(
    str(float(value)) for value in embedding
) + "]"

sql = text("""
    SELECT
        id,
        document_id,
        content,
        chunk_index,
        page_number,
        embedding <=> CAST(:query_vector AS vector(384))
            AS distance
    FROM public.document_chunks
    WHERE embedding IS NOT NULL
      AND document_id = CAST(:document_id AS uuid)
    ORDER BY distance ASC
    LIMIT :top_k
""")

with engine.connect() as connection:
    results = connection.execute(
        sql,
        {
            "query_vector": vector_string,
            "document_id": DOCUMENT_ID,
            "top_k": 3,
        }
    ).fetchall()

    print("\nCOMPLETE SQL RETRIEVAL TEST")
    print("Retrieved rows:", len(results))

    for row in results:
        print("\nChunk ID:", row.id)
        print("Document ID:", row.document_id)
        print("Page:", row.page_number)
        print("Distance:", row.distance)
        print("Content:", row.content)
