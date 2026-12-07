from datetime import datetime, timedelta, timezone

from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import settings


# Password hashing
pwd_context = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto"
)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(
    plain_password: str,
    hashed_password: str
) -> bool:
    return pwd_context.verify(
        plain_password,
        hashed_password
    )


# JWT token generation
def create_access_token(
    data: dict,
    expires_delta: timedelta | None = None
) -> str:
    to_encode = data.copy()

    issued_at = datetime.now(timezone.utc)
    expire = issued_at + (
        expires_delta
        or timedelta(minutes=settings.access_token_expire_minutes)
    )

    # "iat" (issued at) will let us invalidate older tokens later,
    # for example after a password change.
    to_encode.update({"exp": expire, "iat": issued_at})

    return jwt.encode(
        to_encode,
        settings.jwt_secret_key.get_secret_value(),
        algorithm=settings.jwt_algorithm
    )


# JWT token verification
def decode_access_token(token: str):
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key.get_secret_value(),
            algorithms=[settings.jwt_algorithm]
        )
        return payload

    except JWTError:
        return None