from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


def _clean_name(value: str) -> str:
    cleaned = " ".join(value.split())
    if len(cleaned) < 2:
        raise ValueError("Organization name must be at least 2 characters.")
    return cleaned


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _clean_url(value: str | None) -> str | None:
    cleaned = _clean_optional(value)
    if cleaned is None:
        return None
    if not cleaned.lower().startswith(("https://", "http://")):
        raise ValueError("Links must start with https:// or http://")
    return cleaned


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=500)
    website: str | None = Field(default=None, max_length=255)

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        return _clean_name(value)

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("website")
    @classmethod
    def check_website(cls, value: str | None) -> str | None:
        return _clean_url(value)


class OrganizationUpdate(BaseModel):
    """Only the fields that are sent are changed."""

    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=500)
    website: str | None = Field(default=None, max_length=255)
    logo_url: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str | None) -> str | None:
        return None if value is None else _clean_name(value)

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("website", "logo_url")
    @classmethod
    def check_urls(cls, value: str | None) -> str | None:
        return _clean_url(value)

    @model_validator(mode="after")
    def check_something_sent(self) -> "OrganizationUpdate":
        if not self.model_fields_set:
            raise ValueError("Send at least one field to update.")
        return self


class OrgMemberRoleUpdate(BaseModel):
    # The owner role is never assigned here (ownership is transferred).
    role: Literal["admin", "member"]


class OrgWorkspaceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2:
            raise ValueError("Workspace name must be at least 2 characters.")
        return cleaned

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str | None) -> str | None:
        return _clean_optional(value)


class OrgInvitationCreate(BaseModel):
    email: EmailStr
    role: Literal["admin", "member"] = "member"


class OrgInvitationToken(BaseModel):
    token: str = Field(min_length=20, max_length=200)