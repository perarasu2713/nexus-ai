from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator


def _clean_name(value: str) -> str:
    cleaned = " ".join(value.split())

    if len(cleaned) < 2:
        raise ValueError("Workspace name must be at least 2 characters.")

    return cleaned


def _clean_description(value: str | None) -> str | None:
    if value is None:
        return None

    cleaned = value.strip()
    return cleaned or None


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        return _clean_name(value)

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str | None) -> str | None:
        return _clean_description(value)


class WorkspaceUpdate(BaseModel):
    """Only the fields that are sent are changed."""

    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str | None) -> str | None:
        return None if value is None else _clean_name(value)

    @field_validator("description")
    @classmethod
    def check_description(cls, value: str | None) -> str | None:
        return _clean_description(value)

    @model_validator(mode="after")
    def check_something_sent(self) -> "WorkspaceUpdate":
        if not self.model_fields_set:
            raise ValueError("Send at least one field to update.")
        return self


class TransferOwnershipRequest(BaseModel):
    new_owner_id: UUID
    password: str = Field(min_length=1, max_length=128)


class DeleteWorkspaceRequest(BaseModel):
    # Must match the workspace name exactly, as a deliberate confirmation.
    confirm_name: str = Field(min_length=1, max_length=150)
    password: str = Field(min_length=1, max_length=128)