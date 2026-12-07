
from app.database import SessionLocal
from app.services.rag_service import ask_question

DOCUMENT_ID = "56e1c276-143a-4bf6-bcb6-29a0e1a9fff5"


def test_rag():
    db = SessionLocal()

    try:
        print("\n====================================")
        print(" NEXUS AI COMPLETE RAG TEST")
        print("====================================")

        question = "What is NEXUS AI and how does it work?"

        print("\nUSER QUESTION:")
        print(question)

        print("\nRetrieving document information...")
        print("Generating answer using local LLM...\n")

        result = ask_question(
            db=db,
            question=question,
            document_id=DOCUMENT_ID,
            top_k=3
        )

        print("====================================")
        print(" NEXUS AI ANSWER")
        print("====================================")

        print(result["answer"])

        print("\n====================================")
        print(" SOURCE REFERENCES")
        print("====================================")

        for index, source in enumerate(result["sources"], start=1):
            print(f"\nSource {index}")
            print("Document ID:", source["document_id"])
            print("Page:", source["page_number"])
            print("Chunk:", source["chunk_index"])
            print("Similarity:", source["similarity_score"])

        print("\nRetrieved chunks:", result["retrieved_chunks"])

        assert result["retrieved_chunks"] > 0
        assert result["answer"].strip()
        assert len(result["sources"]) > 0

        print("\n====================================")
        print(" COMPLETE RAG TEST PASSED!")
        print("====================================")

    except Exception as error:
        db.rollback()
        print("\nRAG TEST FAILED")
        print("Error:", error)

    finally:
        db.close()


if __name__ == "__main__":
    test_rag()
