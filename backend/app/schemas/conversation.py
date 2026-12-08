from uuid import UUID

from pydantic import BaseModel, Field


class ConversationCreate(BaseModel):
    workspace_id: UUID
    title: str | None = Field(default=None, max_length=255)


class ConversationUpdate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)


class StreamMessageRequest(BaseModel):
    # Required unless regenerate is true.
    question: str | None = Field(default=None, max_length=2000)

    # Optional: restrict the search to one document.
    document_id: UUID | None = None

    top_k: int = Field(default=4, ge=1, le=8)

    # Replace the last answer with a new one for the same question.
    regenerate: bool = False

    # Deep RAG: query expansion + rank fusion + cross-encoder re-ranking.
    deep: bool = False
