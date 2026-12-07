import re

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


# Password policy, shared by registration and password change.
# bcrypt only uses the first 72 BYTES of a password, so the limit is
# measured in bytes (non-English characters can take 2-4 bytes each).
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_BYTES = 72


def validate_password_strength(value: str) -> str:
    if len(value) < PASSWORD_MIN_LENGTH:
        raise ValueError(
            f"Password must be at least {PASSWORD_MIN_LENGTH} characters."
        )

    if len(value.encode("utf-8")) > PASSWORD_MAX_BYTES:
        raise ValueError("Password is too long (maximum 72 characters).")

    if not re.search(r"[A-Za-z]", value):
        raise ValueError("Password must contain at least one letter.")

    if not re.search(r"\d", value):
        raise ValueError("Password must contain at least one number.")

    return value


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str

    @field_validator("password")
    @classmethod
    def check_password(cls, value: str) -> str:
        return validate_password_strength(value)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, value: str) -> str:
        return validate_password_strength(value)

    @model_validator(mode="after")
    def check_passwords_differ(self) -> "ChangePasswordRequest":
        if self.new_password == self.current_password:
            raise ValueError(
                "New password must be different from the current password."
            )
        return self


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, value: str) -> str:
        return validate_password_strength(value)


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class UserResponse(BaseModel):
    id: str
    full_name: str
    email: str
    is_active: bool
    email_verified: bool = False


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse