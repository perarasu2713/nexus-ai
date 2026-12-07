
from sqlalchemy import text

from app.database import engine, SessionLocal
from app.services.embedding_service import generate_embedding

DOCUMENT_ID = "391dbd4a-28be-460c-8899-332f4ae96ad5"
QUESTION = "What does the uploaded PDF say about NEXUS AI?"

embedding = generate_embedding(QUESTION)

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

params = {
    "query_vector": vector_string,
    "document_id": DOCUMENT_ID,
    "top_k": 3,
}

print("\nTEST 1: ENGINE CONNECTION")

with engine.connect() as connection:
    rows = connection.execute(sql, params).fetchall()
    print("Rows:", len(rows))

print("\nTEST 2: SQLALCHEMY SESSION")

db = SessionLocal()

try:
    rows = db.execute(sql, params).fetchall()
    print("Rows:", len(rows))

    for row in rows:
        print("Chunk ID:", row.id)
        print("Distance:", row.distance)

finally:
    db.close()
