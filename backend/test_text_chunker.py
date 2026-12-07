
from app.services.document_processor import process_document
from app.services.text_chunker import chunk_text

print("\n====================================")
print(" NEXUS AI TEXT CHUNKING TEST")
print("====================================")

# Extract text from our sample PDF
result = process_document("test_documents/sample.pdf")

# Generate chunks
chunks = chunk_text(
    pages=result["pages"],
    chunk_size=100,
    overlap=20
)

print("\nOriginal document:", result["filename"])
print("Total characters:", result["character_count"])
print("Total chunks generated:", len(chunks))

print("\nGENERATED CHUNKS:")
print("------------------------------------")

for chunk in chunks:
    print("\nChunk index:", chunk["chunk_index"])
    print("Page number:", chunk["page_number"])
    print("Content:", chunk["content"])
    print("------------------------------------")

# Verify chunk structure
assert len(chunks) > 0, "No chunks generated!"

assert all(
    "chunk_index" in chunk
    and "page_number" in chunk
    and "content" in chunk
    for chunk in chunks
), "Invalid chunk structure!"

assert all(
    chunk["page_number"] == 1
    for chunk in chunks
), "Incorrect PDF page number!"

print("\nSTATUS: TEXT CHUNKING TEST PASSED!")
print("====================================")
