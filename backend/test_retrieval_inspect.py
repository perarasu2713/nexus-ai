from app.database import SessionLocal
from app.services.retrieval_service import search_document_chunks

db = SessionLocal()

try:
    results = search_document_chunks(
        db=db,
        query="What does the uploaded PDF say about NEXUS AI?",
        top_k=3
    )

    print("\nRETRIEVED CHUNKS:", len(results))

    for result in results:
        print("\nCONTENT:", result["content"])
        print("DOCUMENT:", result["document_id"])
        print("PAGE:", result["page_number"])
        print("SIMILARITY:", result["similarity_score"])

finally:
    db.close()