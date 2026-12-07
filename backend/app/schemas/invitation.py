from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class InvitationCreate(BaseModel):
    email: EmailStr
    # Owners are never invited; ownership is transferred instead.
    role: Literal["admin", "editor", "viewer"] = "editor"


class InvitationTokenRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)