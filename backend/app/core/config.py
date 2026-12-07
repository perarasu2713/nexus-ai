"""
Central application settings for NEXUS AI.

All configuration is loaded and validated once, at startup, from
environment variables and backend/.env. A missing or invalid value
stops the application immediately with a clear error message.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/ directory (this file is backend/app/core/config.py)
BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"

# Transitional: some modules and scripts still read os.environ directly.
# Keep loading .env into the process environment until all of them
# use `settings`. Existing environment variables are never overwritten.
load_dotenv(ENV_FILE, override=False)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Application
    app_name: str = "NEXUS AI"
    environment: Literal["development", "staging", "production"] = "development"

    # Database
    database_url: str = Field(min_length=1)

    # Authentication: short-lived access token (kept in browser memory)
    jwt_secret_key: SecretStr = Field(min_length=32)
    jwt_algorithm: Literal["HS256"] = "HS256"
    access_token_expire_minutes: int = Field(default=15, ge=5, le=1440)

    # Authentication: rotating refresh token (HttpOnly cookie)
    refresh_token_expire_days: int = Field(default=7, ge=1, le=90)
    refresh_cookie_name: str = "nexus_refresh"
    refresh_cookie_path: str = "/api/v1/auth"
    # Two browser tabs can refresh at the same moment. A just-rotated
    # token used within this window is treated as a race, not theft.
    refresh_reuse_grace_seconds: int = Field(default=30, ge=0, le=300)

    # Account lockout after repeated wrong passwords
    max_failed_login_attempts: int = Field(default=5, ge=3, le=20)
    account_lockout_minutes: int = Field(default=15, ge=1, le=1440)

    # Frontend origins allowed by CORS
    cors_origins: list[str] = ["http://localhost:5173"]

    # Public address of the frontend, used to build links in emails
    frontend_base_url: str = "http://localhost:5173"

    # Email delivery
    #   console: print emails in the server terminal (development only)
    #   smtp:    send through an SMTP server (Mailpit locally, a real
    #            provider in production)
    email_backend: Literal["console", "smtp"] = "console"
    email_from: str = "NEXUS AI <no-reply@nexus-ai.local>"
    smtp_host: str = "localhost"
    smtp_port: int = Field(default=1025, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_starttls: bool = False

    # Password reset
    password_reset_token_minutes: int = Field(default=30, ge=5, le=1440)
    password_reset_max_per_hour: int = Field(default=3, ge=1, le=20)
    email_verification_token_hours: int = 24
    email_verification_max_per_hour: int = 3

    @field_validator("database_url")
    @classmethod
    def use_psycopg3_driver(cls, value: str) -> str:
        """Make sure SQLAlchemy uses the installed psycopg 3 driver."""
        if value.startswith("postgres://"):
            return value.replace("postgres://", "postgresql+psycopg://", 1)

        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+psycopg://", 1)

        return value

    @model_validator(mode="after")
    def check_production_email(self) -> "Settings":
        if self.environment == "production" and self.email_backend == "console":
            raise ValueError(
                "EMAIL_BACKEND=console prints secrets to logs and is not "
                "allowed in production. Configure SMTP."
            )
        return self

    @property
    def cookie_secure(self) -> bool:
        """Cookies require HTTPS everywhere except local development."""
        return self.environment != "development"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()