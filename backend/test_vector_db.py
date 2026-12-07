
from sqlalchemy import text
from app.database import engine
from app.services.embedding_service import generate_embedding

print("\n====================================")
print(" NEXUS AI SUPABASE VECTOR TEST")
print("====================================")

sample_text = """
NEXUS AI processes enterprise documents
and retrieves relevant information using AI.
"""

try:
    # Generate a real local embedding
    embedding = generate_embedding(sample_text)

    # Convert the embedding into PostgreSQL vector format
    vector_value = str(embedding)

    # Test the vector directly in Supabase without inserting a row
    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT vector_dims(
                    CAST(:embedding AS vector(384))
                ) AS dimensions
            """),
            {"embedding": vector_value}
        )

        dimensions = result.scalar()

    print("Database connection: SUCCESS")
    print("Embedding generation: SUCCESS")
    print("Supabase vector dimensions:", dimensions)

    assert dimensions == 384

    print("\nSTATUS: SUPABASE VECTOR TEST PASSED!")

except Exception as error:
    print("\nVECTOR TEST FAILED")
    print("Error:", error)

finally:
    engine.dispose()

print("====================================")
