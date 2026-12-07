from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.user import User
from app.models.user_session import UserSession
from app.services.auth_service import decode_access_token


bearer_scheme = HTTPBearer()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: Session = Depends(get_db)
) -> User:
    """
    Validate the access token and its server-side session.

    The token must be a valid, unexpired access token, and its session
    family ("sid") must still be active. Logging out, a password change
    or detected token theft therefore takes effect immediately, not
    only when the access token expires.
    """

    credentials_exception = HTTPException(
        status_code=401,
        detail="Invalid or expired authentication token.",
        headers={"WWW-Authenticate": "Bearer"}
    )

    try:
        payload = decode_access_token(credentials.credentials)

        if payload is None or payload.get("type") != "access":
            raise credentials_exception

        user_id = UUID(str(payload.get("sub")))
        family_id = UUID(str(payload.get("sid")))

    except (JWTError, ValueError, TypeError):
        raise credentials_exception

    user = db.get(User, user_id)

    if user is None or not user.is_active:
        raise credentials_exception

    active_session = (
        db.query(UserSession.id)
        .filter(
            UserSession.family_id == family_id,
            UserSession.user_id == user.id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > datetime.now(timezone.utc),
        )
        .first()
    )

    if active_session is None:
        raise credentials_exception

    return user