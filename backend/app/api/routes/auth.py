import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from fastapi.responses import JSONResponse
from sqlalchemy import update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user
from app.database import SessionLocal
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_member import WorkspaceMember
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    VerifyEmailRequest,
)
from app.services.auth_service import (
    hash_password,
    verify_password,
    create_access_token,
)
from app.services.audit_service import create_audit_log
from app.services import email_verification_service as verification_service
from app.services.email_service import (
    send_password_reset_email,
    send_verification_email,
)
from app.services.password_reset_service import (
    ResetTokenInvalid,
    consume_reset_token,
    count_recent_requests,
    create_reset_token,
    invalidate_user_tokens,
)
from app.services.session_service import (
    RefreshTokenInvalid,
    RefreshTokenRace,
    RefreshTokenReused,
    create_session,
    end_session_by_token,
    revoke_all_user_sessions,
    revoke_session_family,
    rotate_session,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Authentication"])

USER_AGENT_MAX_LENGTH = 255
SESSION_ENDED_MESSAGE = "Your session has ended. Please sign in again."
INVALID_CREDENTIALS_MESSAGE = "Invalid email or password."

# A real bcrypt hash used only to spend the same time on unknown emails
# as on real accounts, so response time does not reveal which emails
# are registered.
_DUMMY_PASSWORD_HASH = hash_password("nexus-ai-timing-equalizer-1")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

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
    action: str = "user.login_failed",
    extra: dict[str, Any] | None = None,
) -> None:
    """
    Persist a failed or blocked sign-in event, together with any
    pending lockout counter changes in the same transaction.

    The failed login must still return its original error response,
    so an audit write failure is logged and never masks that error.
    """
    try:
        create_audit_log(
            db=db,
            user_id=user_id,
            action=action,
            resource_type="user",
            resource_id=user_id,
            details={
                "reason": reason,
                **(extra or {}),
                **_client_context(http_request),
            },
        )
        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Failed to record %s audit event.", action)


def _register_failed_attempt(
    db: Session,
    user_id: UUID,
    now: datetime,
) -> tuple[int, datetime | None]:
    """
    Count a wrong password atomically. Lock the account when the limit
    is reached. Returns (attempts, locked_until). Does not commit.
    """
    attempts = db.execute(
        update(User)
        .where(User.id == user_id)
        .values(failed_login_attempts=User.failed_login_attempts + 1)
        .returning(User.failed_login_attempts)
    ).scalar_one()

    if attempts < settings.max_failed_login_attempts:
        return attempts, None

    locked_until = now + timedelta(minutes=settings.account_lockout_minutes)

    db.execute(
        update(User)
        .where(User.id == user_id)
        .values(failed_login_attempts=0, locked_until=locked_until)
    )

    return attempts, locked_until


def _account_locked_error(locked_until: datetime, now: datetime) -> HTTPException:
    seconds = max(1, int((locked_until - now).total_seconds()))
    minutes = math.ceil(seconds / 60)
    unit = "minute" if minutes == 1 else "minutes"

    return HTTPException(
        status_code=429,
        detail=(
            "Too many failed sign-in attempts. "
            f"Try again in {minutes} {unit}."
        ),
        headers={"Retry-After": str(seconds)},
    )


def _issue_access_token(user_id: UUID, family_id: UUID) -> str:
    """Short-lived access token bound to a server-side session family."""
    return create_access_token(
        {
            "sub": str(user_id),
            "sid": str(family_id),
            "type": "access",
        }
    )


def _get_or_create_workspace(db: Session, user: User) -> Workspace:
    """Return the user's oldest owned workspace, creating one if needed."""
    workspace = (
        db.query(Workspace)
        .filter(
            Workspace.owner_id == user.id,
            Workspace.deleted_at.is_(None),
        )
        .order_by(Workspace.created_at.asc())
        .first()
    )

    if workspace is None:
        workspace = Workspace(
            name=f"{user.full_name}'s Workspace",
            description="Personal NEXUS AI knowledge workspace.",
            owner_id=user.id,
        )
        db.add(workspace)
        db.flush()

        db.add(
            WorkspaceMember(
                workspace_id=workspace.id,
                user_id=user.id,
                role="owner",
            )
        )
        db.flush()

    return workspace


def _auth_payload(
    message: str,
    access_token: str,
    user: User,
    workspace: Workspace,
) -> dict[str, Any]:
    """Response body shared by register, login and refresh."""
    return {
        "success": True,
        "message": message,
        "data": {
            "access_token": access_token,
            "token_type": "bearer",
            "expires_in": settings.access_token_expire_minutes * 60,
            "user": {
                "id": str(user.id),
                "full_name": user.full_name,
                "email": user.email,
                "is_active": user.is_active,
                "email_verified": user.email_verified_at is not None,
            },
            "workspace": {
                "id": str(workspace.id),
                "name": workspace.name,
            },
        },
    }


def _set_refresh_cookie(response: Response, raw_token: str) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=raw_token,
        max_age=settings.refresh_token_expire_days * 24 * 60 * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        path=settings.refresh_cookie_path,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.refresh_cookie_name,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        path=settings.refresh_cookie_path,
    )


def _auth_error(
    status_code: int,
    detail: str,
    clear_cookie: bool = True,
) -> JSONResponse:
    """
    Error response that can also clear the refresh cookie.

    (Cookies set on an injected Response are discarded when an
    HTTPException is raised, so errors that must clear the cookie
    return a JSONResponse instead.)
    """
    error_response = JSONResponse(
        status_code=status_code,
        content={"detail": detail},
    )

    if clear_cookie:
        _clear_refresh_cookie(error_response)

    return error_response


def _verification_link(raw_token: str) -> str:
    """
    Link for the verification email. The token goes in the URL fragment
    (#), which browsers never send to servers or put in Referer headers.
    """
    return (
        f"{settings.frontend_base_url.rstrip('/')}"
        f"/verify-email#token={raw_token}"
    )


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(
    request: RegisterRequest,
    http_request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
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

    client = _client_context(http_request)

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
        db.flush()

        # The creator is the workspace's owner member.
        db.add(
            WorkspaceMember(
                workspace_id=workspace.id,
                user_id=user.id,
                role="owner",
            )
        )
        db.flush()

        user_session, refresh_token = create_session(
            db,
            user_id=user.id,
            ip_address=client["ip_address"],
            user_agent=client["user_agent"],
        )
        family_id = user_session.family_id

        verification_token = verification_service.create_verification_token(
            db, user.id, client["ip_address"]
        )
        recipient_name = user.full_name

        # User, workspace, session, verification token and audit entries
        # are saved together.
        create_audit_log(
            db=db,
            user_id=user.id,
            action="user.registered",
            resource_type="user",
            resource_id=user.id,
            details={
                "workspace_id": str(workspace.id),
                "session_family_id": str(family_id),
                **client,
            },
        )

        create_audit_log(
            db=db,
            user_id=user.id,
            action="user.email_verification_sent",
            resource_type="user",
            resource_id=user.id,
            details={"trigger": "registration", **client},
        )

        payload = _auth_payload(
            "Account and workspace created successfully.",
            _issue_access_token(user.id, family_id),
            user,
            workspace,
        )

        db.commit()

    except Exception:
        db.rollback()
        logger.exception("Account registration failed.")
        raise HTTPException(
            status_code=500,
            detail="Account registration failed.",
        )

    # Sent after the response, so a slow mail server never delays sign-up.
    background_tasks.add_task(
        send_verification_email,
        email,
        recipient_name,
        _verification_link(verification_token),
    )

    _set_refresh_cookie(response, refresh_token)
    return payload


@router.post("/login")
def login_user(
    request: LoginRequest,
    http_request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.email == str(request.email).lower()
    ).first()

    # Same public error message for both cases, so the API does not
    # reveal whether an email address is registered.
    if user is None:
        # Spend the same bcrypt time as for a real account.
        verify_password(request.password, _DUMMY_PASSWORD_HASH)

        _record_failed_login(
            db=db,
            http_request=http_request,
            reason="unknown_account",
        )
        raise HTTPException(
            status_code=401,
            detail=INVALID_CREDENTIALS_MESSAGE,
        )

    user_id = user.id
    now = datetime.now(timezone.utc)

    # While locked, the password is not even checked, so guessing
    # cannot continue during the lockout.
    if user.locked_until is not None and user.locked_until > now:
        locked_until = user.locked_until

        _record_failed_login(
            db=db,
            http_request=http_request,
            reason="account_locked",
            user_id=user_id,
            action="user.login_blocked",
        )
        raise _account_locked_error(locked_until, now)

    if not verify_password(request.password, user.password_hash):
        attempts, locked_until = _register_failed_attempt(db, user_id, now)

        if locked_until is not None:
            _record_failed_login(
                db=db,
                http_request=http_request,
                reason="too_many_failed_attempts",
                user_id=user_id,
                action="user.locked",
                extra={
                    "failed_attempts": attempts,
                    "locked_until": locked_until.isoformat(),
                },
            )
            raise _account_locked_error(locked_until, now)

        _record_failed_login(
            db=db,
            http_request=http_request,
            reason="wrong_credentials",
            user_id=user_id,
            extra={"failed_attempts": attempts},
        )
        raise HTTPException(
            status_code=401,
            detail=INVALID_CREDENTIALS_MESSAGE,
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

    client = _client_context(http_request)

    try:
        # A successful sign-in clears the failed-attempt counter.
        if user.failed_login_attempts or user.locked_until is not None:
            user.failed_login_attempts = 0
            user.locked_until = None

        workspace = _get_or_create_workspace(db, user)

        user_session, refresh_token = create_session(
            db,
            user_id=user_id,
            ip_address=client["ip_address"],
            user_agent=client["user_agent"],
        )
        family_id = user_session.family_id

        # Build the response before commit, while attributes are loaded.
        payload = _auth_payload(
            "Login successful.",
            _issue_access_token(user_id, family_id),
            user,
            workspace,
        )

        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.login",
            resource_type="user",
            resource_id=user_id,
            details={
                "workspace_id": str(workspace.id),
                "session_family_id": str(family_id),
                **client,
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Login transaction failed.")
        raise HTTPException(
            status_code=500,
            detail="Login failed. Please try again.",
        )

    _set_refresh_cookie(response, refresh_token)
    return payload


@router.post("/refresh")
def refresh_session(
    http_request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    Exchange the refresh cookie for a new access token.

    The refresh token is rotated on every call. Reusing an old token
    after the grace window ends the whole session family.
    """
    raw_token = http_request.cookies.get(settings.refresh_cookie_name)

    if not raw_token:
        return _auth_error(401, SESSION_ENDED_MESSAGE)

    client = _client_context(http_request)

    try:
        new_session, new_refresh_token = rotate_session(
            db,
            raw_token,
            ip_address=client["ip_address"],
            user_agent=client["user_agent"],
        )
        family_id = new_session.family_id

        user = db.get(User, new_session.user_id)

        if user is None or not user.is_active:
            db.rollback()
            revoke_session_family(db, family_id, "account_inactive")
            db.commit()
            return _auth_error(401, SESSION_ENDED_MESSAGE)

        workspace = _get_or_create_workspace(db, user)

        payload = _auth_payload(
            "Session refreshed.",
            _issue_access_token(user.id, family_id),
            user,
            workspace,
        )

        db.commit()

    except RefreshTokenRace:
        # Another tab refreshed a moment ago; the browser already holds
        # the new cookie. Keep it and let the client retry.
        db.rollback()
        return _auth_error(
            409,
            "Session refresh already in progress. Please retry.",
            clear_cookie=False,
        )

    except RefreshTokenReused as error:
        # The family revocation is pending in this transaction.
        try:
            create_audit_log(
                db=db,
                user_id=error.user_id,
                action="session.reuse_detected",
                resource_type="user",
                resource_id=error.user_id,
                details={
                    "session_family_id": str(error.family_id),
                    **client,
                },
            )
            db.commit()

        except SQLAlchemyError:
            db.rollback()
            logger.exception("Failed to end a reused session family.")

        logger.warning(
            "Refresh token reuse detected for user %s; session family ended.",
            error.user_id,
        )
        return _auth_error(401, SESSION_ENDED_MESSAGE)

    except RefreshTokenInvalid:
        db.rollback()
        return _auth_error(401, SESSION_ENDED_MESSAGE)

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Session refresh failed.")
        return _auth_error(
            500,
            "Could not refresh the session. Please try again.",
            clear_cookie=False,
        )

    _set_refresh_cookie(response, new_refresh_token)
    return payload


@router.post("/logout")
def logout_user(
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    End the current session on the server and clear the refresh cookie.

    Works even when the access token has already expired. Safe to call
    more than once.
    """
    raw_token = http_request.cookies.get(settings.refresh_cookie_name)

    try:
        if raw_token:
            ended_session = end_session_by_token(db, raw_token, "logout")

            if ended_session is not None:
                create_audit_log(
                    db=db,
                    user_id=ended_session.user_id,
                    action="user.logout",
                    resource_type="user",
                    resource_id=ended_session.user_id,
                    details={
                        "session_family_id": str(ended_session.family_id),
                        **_client_context(http_request),
                    },
                )

            db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Logout failed.")
        return _auth_error(500, "Sign-out failed. Please try again.")

    logout_response = JSONResponse(
        content={"success": True, "message": "Signed out."}
    )
    _clear_refresh_cookie(logout_response)
    return logout_response


@router.post("/change-password")
def change_password(
    request: ChangePasswordRequest,
    http_request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Change the signed-in user's password.

    Requires the current password. Ends every session of the user on
    every device, then signs the current device back in with a fresh
    session, so a stolen session cannot outlive a password change.
    """
    client = _client_context(http_request)

    # get_current_user loads the user in its own session; use ours.
    user = db.get(User, current_user.id)

    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail=SESSION_ENDED_MESSAGE)

    user_id = user.id

    if not verify_password(request.current_password, user.password_hash):
        try:
            create_audit_log(
                db=db,
                user_id=user_id,
                action="user.password_change_failed",
                resource_type="user",
                resource_id=user_id,
                details={"reason": "wrong_current_password", **client},
            )
            db.commit()
        except SQLAlchemyError:
            db.rollback()
            logger.exception("Failed to record user.password_change_failed.")

        # 400, not 401: the session is valid, only the password was wrong.
        raise HTTPException(
            status_code=400,
            detail="Current password is incorrect.",
        )

    try:
        user.password_hash = hash_password(request.new_password)

        sessions_ended = revoke_all_user_sessions(
            db, user_id, "password_changed"
        )

        user_session, refresh_token = create_session(
            db,
            user_id=user_id,
            ip_address=client["ip_address"],
            user_agent=client["user_agent"],
        )
        family_id = user_session.family_id

        workspace = _get_or_create_workspace(db, user)

        payload = _auth_payload(
            "Password changed. You have been signed out on other devices.",
            _issue_access_token(user_id, family_id),
            user,
            workspace,
        )

        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.password_changed",
            resource_type="user",
            resource_id=user_id,
            details={
                "sessions_ended": sessions_ended,
                "session_family_id": str(family_id),
                **client,
            },
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Password change failed.")
        raise HTTPException(
            status_code=500,
            detail="Password change failed. Please try again.",
        )

    _set_refresh_cookie(response, refresh_token)
    return payload


FORGOT_PASSWORD_MESSAGE = (
    "If an account exists for this email, a password reset link "
    "has been sent."
)


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
def forgot_password(
    request: ForgotPasswordRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """
    Start a password reset.

    Always returns the same response, whether or not the email belongs
    to an account, so it cannot be used to discover registered emails.
    The email itself is sent in the background after the response.
    """
    client = _client_context(http_request)
    generic_response = {"success": True, "message": FORGOT_PASSWORD_MESSAGE}

    user = db.query(User).filter(
        User.email == str(request.email).lower()
    ).first()

    try:
        if user is None or not user.is_active:
            create_audit_log(
                db=db,
                user_id=user.id if user else None,
                action="user.password_reset_requested",
                resource_type="user",
                resource_id=user.id if user else None,
                details={"outcome": "no_active_account", **client},
            )
            db.commit()
            return generic_response

        user_id = user.id
        recipient_email = user.email
        recipient_name = user.full_name

        if count_recent_requests(db, user_id) >= settings.password_reset_max_per_hour:
            create_audit_log(
                db=db,
                user_id=user_id,
                action="user.password_reset_requested",
                resource_type="user",
                resource_id=user_id,
                details={"outcome": "rate_limited", **client},
            )
            db.commit()
            return generic_response

        raw_token = create_reset_token(db, user_id, client["ip_address"])

        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.password_reset_requested",
            resource_type="user",
            resource_id=user_id,
            details={"outcome": "email_sent", **client},
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Password reset request failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not process the request. Please try again.",
        )

    # The token goes in the URL fragment (#), which browsers never send
    # to servers or include in Referer headers.
    reset_link = (
        f"{settings.frontend_base_url.rstrip('/')}"
        f"/reset-password#token={raw_token}"
    )

    background_tasks.add_task(
        send_password_reset_email,
        recipient_email,
        recipient_name,
        reset_link,
    )

    return generic_response


@router.post("/reset-password")
def reset_password(
    request: ResetPasswordRequest,
    http_request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """
    Finish a password reset with a valid, unused, unexpired token.

    Sets the new password, clears any lockout, invalidates all other
    reset links and ends every session on every device.
    """
    client = _client_context(http_request)

    try:
        token_row = consume_reset_token(db, request.token)

        user = db.get(User, token_row.user_id)

        if user is None or not user.is_active:
            raise ResetTokenInvalid()

        user_id = user.id

        user.password_hash = hash_password(request.new_password)
        user.failed_login_attempts = 0
        user.locked_until = None

        # Opening the reset link proves the user controls this inbox.
        if user.email_verified_at is None:
            user.email_verified_at = datetime.now(timezone.utc)

        invalidate_user_tokens(db, user_id)

        sessions_ended = revoke_all_user_sessions(
            db, user_id, "password_reset"
        )

        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.password_reset_completed",
            resource_type="user",
            resource_id=user_id,
            details={"sessions_ended": sessions_ended, **client},
        )

        db.commit()

    except ResetTokenInvalid:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail=(
                "This reset link is invalid or has expired. "
                "Please request a new one."
            ),
        )

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Password reset failed.")
        raise HTTPException(
            status_code=500,
            detail="Password reset failed. Please try again.",
        )

    # Any refresh cookie in this browser belongs to an ended session.
    _clear_refresh_cookie(response)

    return {
        "success": True,
        "message": (
            "Your password has been reset. "
            "Please sign in with your new password."
        ),
    }


VERIFY_LINK_INVALID_MESSAGE = (
    "This verification link is invalid or has expired. "
    "Please request a new one."
)


@router.post("/verify-email")
def verify_email(
    request: VerifyEmailRequest,
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    Confirm an email address with a valid, unused, unexpired token.

    Does not require sign-in, because the link may be opened in a
    different browser or on a phone.
    """
    client = _client_context(http_request)

    try:
        user_id = verification_service.consume_verification_token(
            db, request.token
        )

        user = db.get(User, user_id)

        if user is None or not user.is_active:
            raise verification_service.VerificationTokenInvalid()

        if user.email_verified_at is None:
            user.email_verified_at = datetime.now(timezone.utc)

            create_audit_log(
                db=db,
                user_id=user_id,
                action="user.email_verified",
                resource_type="user",
                resource_id=user_id,
                details={**client},
            )

        # Any other pending verification links are no longer needed.
        verification_service.invalidate_user_tokens(db, user_id)

        db.commit()

    except verification_service.VerificationTokenInvalid:
        db.rollback()
        raise HTTPException(status_code=400, detail=VERIFY_LINK_INVALID_MESSAGE)

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Email verification failed.")
        raise HTTPException(
            status_code=500,
            detail="Email verification failed. Please try again.",
        )

    return {
        "success": True,
        "message": "Your email address has been verified.",
    }


@router.post("/resend-verification", status_code=status.HTTP_202_ACCEPTED)
def resend_verification(
    http_request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Send a new verification email to the signed-in user.

    Issuing a new link invalidates older ones. Limited per hour.
    """
    client = _client_context(http_request)

    # get_current_user loads the user in its own session; use ours.
    user = db.get(User, current_user.id)

    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail=SESSION_ENDED_MESSAGE)

    if user.email_verified_at is not None:
        return {
            "success": True,
            "message": "Your email address is already verified.",
            "already_verified": True,
        }

    user_id = user.id
    recipient_email = user.email
    recipient_name = user.full_name

    try:
        recent = verification_service.count_recent_requests(db, user_id)

        if recent >= settings.email_verification_max_per_hour:
            raise HTTPException(
                status_code=429,
                detail=(
                    "Too many verification emails requested. "
                    "Please try again in an hour."
                ),
            )

        raw_token = verification_service.create_verification_token(
            db, user_id, client["ip_address"]
        )

        create_audit_log(
            db=db,
            user_id=user_id,
            action="user.email_verification_sent",
            resource_type="user",
            resource_id=user_id,
            details={"trigger": "resend", **client},
        )

        db.commit()

    except SQLAlchemyError:
        db.rollback()
        logger.exception("Resending the verification email failed.")
        raise HTTPException(
            status_code=500,
            detail="Could not send the verification email. Please try again.",
        )

    background_tasks.add_task(
        send_verification_email,
        recipient_email,
        recipient_name,
        _verification_link(raw_token),
    )

    return {
        "success": True,
        "message": "Verification email sent. Please check your inbox.",
        "already_verified": False,
    }