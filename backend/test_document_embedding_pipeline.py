
from pathlib import Path

from app.database import SessionLocal
from app.models.document import Document
from app.models.document_chunk import DocumentChunk

from app.services.document_processor import process_document
from app.services.text_chunker import chunk_text
from app.services.embedding_storage_service import store_document_chunks


DOCUMENT_ID = "56e1c276-143a-4bf6-bcb6-29a0e1a9fff5"


def test_document_embedding_pipeline():
    db = SessionLocal()

    try:
        print("\n====================================")
        print(" NEXUS AI DOCUMENT EMBEDDING PIPELINE")
        print("====================================")

        # Step 1: Locate the sample PDF
        pdf_path = (
            Path(__file__).resolve().parent
            / "test_documents"
            / "sample.pdf"
        )

        print("\nStep 1: Processing PDF...")

        result = process_document(str(pdf_path))

        print("Document:", result["filename"])
        print("Characters:", result["character_count"])

        # Step 2: Generate text chunks
        print("\nStep 2: Generating chunks...")

        chunks = chunk_text(
            pages=result["pages"],
            chunk_size=1000,
            overlap=200
        )

        print("Chunks generated:", len(chunks))

        if not chunks:
            raise ValueError("No chunks generated.")

        # Step 3: Check the document record
        print("\nStep 3: Checking document record...")

        document = db.get(Document, DOCUMENT_ID)

        if document is None:
            raise ValueError("Test document not found.")

        # Prevent accidental duplicate insertion
        existing_count = (
            db.query(DocumentChunk)
            .filter(
                DocumentChunk.document_id == DOCUMENT_ID
            )
            .count()
        )

        if existing_count > 0:
            raise ValueError(
                f"This document already has {existing_count} chunks. "
                "Skipping duplicate insertion."
            )

        print("Document record verified.")

        # Step 4: Generate and store embeddings
        print("\nStep 4: Generating and storing embeddings...")

        stored_count = store_document_chunks(
            db=db,
            document_id=DOCUMENT_ID,
            chunks=chunks
        )

        print("Chunks stored:", stored_count)

        # Step 5: Verify database records
        print("\nStep 5: Verifying Supabase...")

        saved_chunks = (
            db.query(DocumentChunk)
            .filter(
                DocumentChunk.document_id == DOCUMENT_ID
            )
            .order_by(DocumentChunk.chunk_index)
            .all()
        )

        for chunk in saved_chunks:
            print(
                f"Chunk {chunk.chunk_index}: "
                f"Page {chunk.page_number}, "
                f"Vector dimensions: {len(chunk.embedding)}"
            )

        assert len(saved_chunks) == stored_count
        assert all(len(chunk.embedding) == 384 for chunk in saved_chunks)

        print("\n====================================")
        print(" PIPELINE TEST PASSED!")
        print("====================================")

    except Exception as error:
        db.rollback()
        print("\nPIPELINE TEST FAILED")
        print("Error:", error)

    finally:
        db.close()


if __name__ == "__main__":
    test_document_embedding_pipeline()
