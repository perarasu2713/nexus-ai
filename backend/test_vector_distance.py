
from sqlalchemy import text
from app.database import engine

document_id = "391dbd4a-28be-460c-8899-332f4ae96ad5"

query = text("""
    SELECT
        id,
        document_id,
        vector_dims(embedding) AS dimensions,
        embedding IS NULL AS is_null,
        embedding <=> (
            SELECT embedding
            FROM public.document_chunks
            WHERE document_id = CAST(:doc_id AS uuid)
            LIMIT 1
        ) AS distance
    FROM public.document_chunks
    WHERE document_id = CAST(:doc_id AS uuid)
""")

with engine.connect() as connection:
    results = connection.execute(
        query,
        {"doc_id": document_id}
    ).fetchall()

    print("VECTOR DISTANCE DIAGNOSTIC")
    print("==========================")

    for row in results:
        print("Chunk ID:", row.id)
        print("Document ID:", row.document_id)
        print("Dimensions:", row.dimensions)
        print("Embedding is NULL:", row.is_null)
        print("Cosine distance:", row.distance)
