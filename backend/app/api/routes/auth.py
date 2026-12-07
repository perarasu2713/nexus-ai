import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.auth import RegisterRequest, LoginRequest
from app.services.auth_service import (
    hash_password,
    verify_password,
    create_access_token,
)
from app.services.audit_service import create_audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Authentication"])

USER_AGENT_MAX_LENGTH = 255


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _client_context(http_request: Request) -> dict[str, Any]:
    """
    Non-sensitive request metadata for security audit events.

    Never include passwords, password hashes, tokens or secrets here.
    """
    client_host = http_request.client.host if http_request.client else None
    user_agent = http_request.headers.get("user-agent", "")[:USER_AGENT_MAX_LENGTH]

    return {
        "ip_address": client_host,
        "user_agent": user_agent or None,
    }


def _record_failed_login(
    db: Session,
    http_request: Request,
    reason: str,
    user_id: UUID | None = None,
) -> None:
    """
    Persist a user.login_failed event.

    The failed login must still return its original 401/403 response,
    so an audit write failure is logged and never masks that error.
    """
    try:
        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.login_failed",
            resource_type="user",
            resource_id=user_id,
            details={
                "reason": reason,
                **_client_context(http_request),
            },
        )
        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to record user.login_failed audit event.")


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(
    request: RegisterRequest,
    http_request: Request,
    db: Session = Depends(get_db),
):
    email = str(request.email).lower()

    existing_user = db.query(User).filter(
        User.email == email
    ).first()

    if existing_user:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists.",
        )

    try:
        user = User(
            full_name=request.full_name.strip(),
            email=email,
            password_hash=hash_password(request.password),
            is_active=True,
        )

        db.add(user)
        db.flush()

        workspace = Workspace(
            name=f"{user.full_name}'s Workspace",
            description="Personal NEXUS AI knowledge workspace.",
            owner_id=user.id,
        )

        db.add(workspace)

        # Assigns workspace.id so the audit entry can reference it.
        db.flush()

        # Recorded in the same transaction as the user and workspace:
        # either all three are saved, or none are.
        create_audit_log(
            db=db,
            user_id=user.id,
            action="user.registered",
            resource_type="user",
            resource_id=user.id,
            details={
                "workspace_id": str(workspace.id),
                **_client_context(http_request),
            },
        )

        db.commit()

        db.refresh(user)
        db.refresh(workspace)

        token = create_access_token({"sub": str(user.id)})

        return {
            "success": True,
            "message": "Account and workspace created successfully.",
            "data": {
                "access_token": token,
                "token_type": "bearer",
                "user": {
                    "id": str(user.id),
                    "full_name": user.full_name,
                    "email": user.email,
                    "is_active": user.is_active,
                },
                "workspace": {
                    "id": str(workspace.id),
                    "name": workspace.name,
                },
            },
        }

    except Exception:
        db.rollback()
        logger.exception("Account registration failed.")
        raise HTTPException(
            status_code=500,
            detail="Account registration failed.",
        )


@router.post("/login")
def login_user(
    request: LoginRequest,
    http_request: Request,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.email == str(request.email).lower()
    ).first()

    # Same public error message for both cases, so the API does not
    # reveal whether an email address is registered.
    if user is None:
        _record_failed_login(
            db=db,
            http_request=http_request,
            reason="unknown_account",
        )
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password.",
        )

    user_id = user.id

    if not verify_password(request.password, user.password_hash):
        _record_failed_login(
            db=db,
            http_request=http_request,
            reason="wrong_credentials",
            user_id=user_id,
        )
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        _record_failed_login(
            db=db,
            http_request=http_request,
            reason="account_inactive",
            user_id=user_id,
        )
        raise HTTPException(
            status_code=403,
            detail="This account is inactive.",
        )

    try:
        workspace = (
            db.query(Workspace)
            .filter(Workspace.owner_id == user_id)
            .order_by(Workspace.created_at.asc())
            .first()
        )

        if workspace is None:
            workspace = Workspace(
                name=f"{user.full_name}'s Workspace",
                description="Personal NEXUS AI knowledge workspace.",
                owner_id=user_id,
            )
            db.add(workspace)
            db.flush()

        token = create_access_token({"sub": str(user_id)})

        # Build the response before commit, while attributes are loaded.
        response = {
            "success": True,
            "message": "Login successful.",
            "data": {
                "access_token": token,
                "token_type": "bearer",
                "user": {
                    "id": str(user_id),
                    "full_name": user.full_name,
                    "email": user.email,
                    "is_active": user.is_active,
                },
                "workspace": {
                    "id": str(workspace.id),
                    "name": workspace.name,
                },
            },
        }

        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.login",
            resource_type="user",
            resource_id=user_id,
            details={
                "workspace_id": str(workspace.id),
                **_client_context(http_request),
            },
        )

        # Saves the audit entry (and a newly created workspace, if any).
        db.commit()

        return response

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Login transaction failed.")
        raise HTTPException(
            status_code=500,
            detail="Login failed. Please try again.",
        )