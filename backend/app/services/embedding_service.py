
from sentence_transformers import SentenceTransformer

# Local embedding model
MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"

# Vector dimensions
EMBEDDING_DIMENSION = 384

# Load the model once when the service starts
model = SentenceTransformer(MODEL_NAME)


def generate_embedding(text: str) -> list[float]:
    """
    Generate a 384-dimensional embedding using a local model.
    """

    if not text or not text.strip():
        raise ValueError("Cannot generate an embedding for empty text.")

    embedding = model.encode(
        text.strip(),
        convert_to_numpy=True,
        normalize_embeddings=True
    )

    return embedding.tolist()
