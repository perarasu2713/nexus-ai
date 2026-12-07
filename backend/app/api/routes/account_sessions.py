"""
Active sessions ("Where you're signed in").

A "session" here is a refresh-token family: one sign-in on one device.
Each family has exactly one active row at a time (older rows are
revoked with reason "rotated" on every refresh).

These routes live under /account (not /auth) so the frontend's API
client renews an expired access token automatically for them.
"""

import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.database import SessionLocal
from app.models.user import User
from app.models.user_session import UserSession
from app.services.audit_service import create_audit_log
from app.services.auth_service import decode_access_token
from app.services.session_service import revoke_session_family

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/account/sessions")

USER_AGENT_MAX_LENGTH = 255


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _current_family_id(http_request: Request) -> UUID | None:
    """
    The session family of the access token used for this request.

    get_current_user has already validated the token; this only reads
    its "sid" claim so the current device can be marked.
    """
    authorization = http_request.headers.get("authorization", "")
    scheme, _, token = authorization.partition(" ")

    if scheme.lower() != "bearer" or not token:
        return None

    payload = decode_access_token(token)

    if not payload or not payload.get("sid"):
        return None

    try:
        return UUID(payload["sid"])
    except (TypeError, ValueError):
        return None


def _client_context(http_request: Request) -> dict[str, Any]:
    client_host = http_request.client.host if http_request.client else None
    user_agent = http_request.headers.get("user-agent", "")[:USER_AGENT_MAX_LENGTH]
    return {"ip_address": client_host, "user_agent": user_agent or None}


def _active_sessions(db: Session, user_id: UUID) -> list[UserSession]:
    now = datetime.now(timezone.utc)
    return (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user_id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .order_by(UserSession.created_at.desc())
        .all()
    )


@router.get("")
def list_sessions(
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List the signed-in devices of the current user, newest activity first."""
    current_family_id = _current_family_id(http_request)
    active = _active_sessions(db, current_user.id)

    family_ids = [row.family_id for row in active]
    signed_in_at: dict[UUID, datetime] = {}

    if family_ids:
        # When each sign-in started: the oldest row of its family.
        signed_in_at = dict(
            db.query(UserSession.family_id, func.min(UserSession.created_at))
            .filter(UserSession.family_id.in_(family_ids))
            .group_by(UserSession.family_id)
            .all()
        )

    sessions = [
        {
            "id": str(row.family_id),
            "ip_address": row.ip_address,
            "user_agent": row.user_agent,
            "signed_in_at": signed_in_at.get(row.family_id, row.created_at).isoformat(),
            # The active row is created on each refresh, so its
            # creation time is the last time this device was active.
            "last_active_at": row.created_at.isoformat(),
            "expires_at": row.expires_at.isoformat(),
            "is_current": row.family_id == current_family_id,
        }
        for row in active
    ]

    # Current device first, then the rest by recent activity.
    sessions.sort(key=lambda item: not item["is_current"])

    return {"success": True, "data": {"sessions": sessions}}


@router.delete("/{session_id}")
def revoke_session(
    session_id: UUID,
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Sign out one other device."""
    if session_id == _current_family_id(http_request):
        raise HTTPException(
            status_code=400,
            detail="This is your current session. Use Logout to sign out here.",
        )

    user_id = current_user.id

    # Only the user's own sessions can be ended. Someone else's session
    # id gets the same 404 as an unknown one.
    owned = (
        db.query(UserSession.id)
        .filter(
            UserSession.family_id == session_id,
            UserSession.user_id == user_id,
        )
        .first()
    )

    if owned is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    try:
        ended = revoke_session_family(db, session_id, "revoked_by_user")

        if ended:
            create_audit_log(
                db=db,
                user_id=user_id,
                action="session.revoked",
                resource_type="user",
                resource_id=user_id,
                details={
                    "session_family_id": str(session_id),
                    **_client_context(http_request),
                },
            )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to end a session.")
        raise HTTPException(
            status_code=500,
            detail="Could not sign out that device. Please try again.",
        )

    return {
        "success": True,
        "message": "That device has been signed out." if ended else "That session had already ended.",
    }


@router.post("/revoke-others")
def revoke_other_sessions(
    http_request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Sign out every device except this one."""
    current_family_id = _current_family_id(http_request)

    if current_family_id is None:
        raise HTTPException(status_code=401, detail="Invalid or expired authentication token.")

    user_id = current_user.id

    try:
        other_family_ids = {
            row.family_id
            for row in _active_sessions(db, user_id)
            if row.family_id != current_family_id
        }

        for family_id in other_family_ids:
            revoke_session_family(db, family_id, "revoked_by_user")

        create_audit_log(
            db=db,
            user_id=user_id,
            action="session.revoked_others",
            resource_type="user",
            resource_id=user_id,
            details={
                "sessions_ended": len(other_family_ids),
                "kept_session_family_id": str(current_family_id),
                **_client_context(http_request),
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to end other sessions.")
        raise HTTPException(
            status_code=500,
            detail="Could not sign out other devices. Please try again.",
        )

    count = len(other_family_ids)
    unit = "device" if count == 1 else "devices"

    return {
        "success": True,
        "message": f"Signed out {count} other {unit}.",
        "sessions_ended": count,
    }