
from pydantic import BaseModel, Field
from typing import Optional
from uuid import UUID


class ChatRequest(BaseModel):
    question: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description="User question about uploaded documents"
        
    )

    document_id: Optional[str] = Field(
        default=None,
        description="Optional document UUID to restrict the search"
    )

    top_k: int = Field(
        default=3,
        ge=1,
        le=10,
        description="Number of relevant document chunks to retrieve"
    )

    workspace_id: UUID | None = None

    
