
from sqlalchemy import text

from app.database import engine

DOCUMENT_ID = "391dbd4a-28be-460c-8899-332f4ae96ad5"

queries = {
    "1. Total chunks": """
        SELECT COUNT(*)
        FROM public.document_chunks
    """,

    "2. Document ID filter": """
        SELECT COUNT(*)
        FROM public.document_chunks
        WHERE document_id = CAST(:doc_id AS uuid)
    """,

    "3. Document ID and embedding filter": """
        SELECT COUNT(*)
        FROM public.document_chunks
        WHERE document_id = CAST(:doc_id AS uuid)
          AND embedding IS NOT NULL
    """,

    "4. Matching document IDs": """
        SELECT document_id
        FROM public.document_chunks
    """,
}

with engine.connect() as connection:

    print("\nNEXUS AI RETRIEVAL FILTER DIAGNOSTIC")
    print("=" * 45)

    for title, query in queries.items():

        print(f"\n{title}")

        result = connection.execute(
            text(query),
            {"doc_id": DOCUMENT_ID}
        )

        for row in result.fetchall():
            print(row)
