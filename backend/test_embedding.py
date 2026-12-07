
from app.services.embedding_service import (
    generate_embedding,
    EMBEDDING_DIMENSION
)

print("\n====================================")
print(" NEXUS AI LOCAL EMBEDDING TEST")
print("====================================")

sample_text = """
NEXUS AI is an enterprise knowledge intelligence platform.
It uses Retrieval Augmented Generation to answer questions
from uploaded documents.
"""

try:
    embedding = generate_embedding(sample_text)

    print("Status: SUCCESS")
    print("Model: all-MiniLM-L6-v2")
    print("Vector dimensions:", len(embedding))
    print("Expected dimensions:", EMBEDDING_DIMENSION)
    print("First 5 values:", embedding[:5])

    assert len(embedding) == EMBEDDING_DIMENSION

    print("\nSTATUS: EMBEDDING TEST PASSED!")

except Exception as error:
    print("\nEMBEDDING TEST FAILED")
    print("Error:", error)

print("====================================")
