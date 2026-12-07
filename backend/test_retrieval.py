
from app.database import SessionLocal
from app.services.retrieval_service import search_document_chunks

DOCUMENT_ID = "56e1c276-143a-4bf6-bcb6-29a0e1a9fff5"

db = SessionLocal()

try:
    print("\n====================================")
    print(" NEXUS AI SEMANTIC SEARCH TEST")
    print("====================================")

    query = "What is NEXUS AI and how does it work?"

    print("\nSearch query:", query)
    print("\nSearching Supabase...")

    results = search_document_chunks(
        db=db,
        query=query,
        document_id=DOCUMENT_ID,
        top_k=3
    )

    if not results:
        print("\nNo matching document chunks found.")
    else:
        print("\nRETRIEVED RESULTS:")

        for index, result in enumerate(results, start=1):
            print(f"\nResult {index}")
            print("Chunk ID:", result["chunk_id"])
            print("Page:", result["page_number"])
            print("Similarity:", result["similarity_score"])
            print("Content:", result["content"])

        print("\nSTATUS: SEMANTIC SEARCH PASSED!")

except Exception as error:
    print("\nSEARCH TEST FAILED")
    print("Error:", error)

finally:
    db.close()

print("\n====================================")
