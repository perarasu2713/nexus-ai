
from app.database import SessionLocal
from app.services.retrieval_service import search_document_chunks

db = SessionLocal()

try:
    questions = [
        "What are the candidate's technical skills?",
        "What are the candidate's educational qualifications?",
        "What projects has the candidate developed?",
        "Describe the candidate's internship experience."
    ]

    document_id = "0a9d6a1c-6e4c-4e11-abef-ac981b8e7af3"

    for question in questions:
        print("\n" + "=" * 70)
        print("QUESTION:", question)
        print("=" * 70)

        results = search_document_chunks(
            db=db,
            query=question,
            document_id=document_id,
            top_k=3
        )

        for result in results:
            print("\nSimilarity:", result["similarity_score"])
            print("Keyword score:", result["keyword_score"])
            print("Chunk index:", result["chunk_index"])
            print("Content:")
            print(result["content"][:500])
            
        

finally:
    db.close()
