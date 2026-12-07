
from uuid import UUID

from app.database import SessionLocal
from app.services.retrieval_service import search_document_chunks

DOCUMENT_ID = UUID(
    "391dbd4a-28be-460c-8999-332f4ae96ad5"
)

QUESTION = "What does the uploaded PDF say about NEXUS AI?"


db = SessionLocal()

try:
    print("\nNEXUS AI UPDATED RETRIEVAL TEST")
    print("=" * 40)

    results = search_document_chunks(
        db=db,
        query=QUESTION,
        document_id=DOCUMENT_ID,
        top_k=3
    )

    print("Retrieved chunks:", len(results))

    for index, result in enumerate(results, start=1):
        print(f"\nResult {index}")
        print("Chunk ID:", result["chunk_id"])
        print("Document ID:", result["document_id"])
        print("Page:", result["page_number"])
        print("Similarity:", result["similarity_score"])
        print("Content:", result["content"])

    if results:
        print("\nSTATUS: RETRIEVAL SUCCESS")
    else:
        print("\nSTATUS: NO RESULTS")

finally:
    db.close()
