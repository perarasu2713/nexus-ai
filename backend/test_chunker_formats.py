
from app.services.document_processor import process_document
from app.services.text_chunker import chunk_text

print("\n====================================")
print(" NEXUS AI MULTI-FORMAT CHUNKING TEST")
print("====================================")

files = [
    ("test_documents/sample.pdf", "pdf"),
    ("test_documents/sample.docx", "docx")
]

for file_path, file_type in files:

    print(f"\nTesting: {file_path}")

    result = process_document(file_path)

    chunks = chunk_text(
        pages=result["pages"],
        chunk_size=100,
        overlap=20
    )

    print("Characters:", result["character_count"])
    print("Chunks generated:", len(chunks))

    assert len(chunks) > 0, "No chunks generated!"

    for chunk in chunks:
        assert chunk["content"].strip(), "Empty chunk!"

        if file_type == "pdf":
            assert chunk["page_number"] is not None, (
                "PDF page number is missing!"
            )

        elif file_type == "docx":
            print(
                "DOCX page number:",
                chunk["page_number"],
                "(not available from standard DOCX extraction)"
            )

    print("STATUS: PASSED")

print("\n====================================")
print(" ALL DOCUMENT FORMAT TESTS PASSED!")
print("====================================")
