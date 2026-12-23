import uuid
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional
import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .config import ACCESS_TOKEN_EXPIRE_MINUTES, COOKIE_NAME, JWT_ALGORITHM, SECRET_KEY
from .database import get_db
from .models import Pharmacy, RevokedToken, User

_ROLE_ALIASES = {
    "pharmacy": "pharmacy_owner",
    "chemist": "pharmacy_owner",
}


class StructuredHTTPException(HTTPException):
    """HTTPException carrying a machine-readable error code alongside backwards-compatible detail."""

    def __init__(
        self,
        status_code: int,
        detail: str,
        error_code: str,
        headers: Optional[dict] = None,
    ) -> None:
        merged_headers = dict(headers or {})
        merged_headers["X-Error-Code"] = error_code
        super().__init__(status_code=status_code, detail=detail, headers=merged_headers)
        self.error_code = error_code


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    if not password_hash:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user: User, expires_delta: Optional[timedelta] = None) -> str:
    """Create a signed JWT access token with unique jti and token_version for revocation."""
    now = datetime.now(timezone.utc)
    delta = expires_delta if expires_delta is not None else timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": user.id,
        "role": user.role,
        "email": user.email,
        "tv": int(getattr(user, "token_version", 0) or 0),
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int((now + delta).timestamp()),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)


def extract_token(request: Request) -> Optional[str]:
    """Extract JWT token from HttpOnly cookie or Authorization Bearer header."""
    cookie_token = request.cookies.get(COOKIE_NAME)
    if cookie_token:
        return cookie_token.strip()
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[len("Bearer "):].strip()
        if token:
            return token
    return None


def decode_token_payload(token: str) -> dict:
    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "sub", "jti"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired, please sign in again",
            error_code="TOKEN_EXPIRED",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except jwt.PyJWTError as exc:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            error_code="TOKEN_INVALID",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    if not payload.get("sub") or not payload.get("jti"):
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
            error_code="TOKEN_INVALID",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


def revoke_token_string(token: str, db: Session) -> None:
    """Persist a token's jti in RevokedToken so it cannot be reused after logout."""
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        return

    jti = payload.get("jti")
    exp_ts = payload.get("exp")
    if not jti or not exp_ts:
        return

    now = datetime.now(timezone.utc)
    # Prune expired revocation records opportunistically
    db.query(RevokedToken).filter(RevokedToken.expires_at < now).delete(synchronize_session=False)

    if not db.query(RevokedToken.jti).filter(RevokedToken.jti == jti).first():
        db.add(
            RevokedToken(
                jti=jti,
                expires_at=datetime.fromtimestamp(exp_ts, tz=timezone.utc),
            )
        )
        db.commit()


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """Validate JWT from HttpOnly cookie or Bearer header, checking revocation, token_version, and user state."""
    token = extract_token(request)
    if not token:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            error_code="AUTH_REQUIRED",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_token_payload(token)
    jti = payload["jti"]
    if db.query(RevokedToken.jti).filter(RevokedToken.jti == jti).first():
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been signed out",
            error_code="TOKEN_REVOKED",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.query(User).filter(User.id == payload["sub"], User.is_active == True).first()  # noqa: E712
    if not user:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive",
            error_code="USER_NOT_FOUND",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_tv = payload.get("tv")
    user_tv = int(getattr(user, "token_version", 0) or 0)
    if token_tv is not None and int(token_tv) != user_tv:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session invalidated; please sign in again",
            error_code="TOKEN_REVOKED",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


# Canonical alias matching Phase 2 specification
require_auth = get_current_user


def require_role(*allowed_roles: str) -> Callable[..., User]:
    """Dependency factory enforcing one or more allowed roles (maps 'pharmacy' -> 'pharmacy_owner')."""
    normalized = {_ROLE_ALIASES.get(r.strip().lower(), r.strip().lower()) for r in allowed_roles}

    def _dependency(current_user: User = Depends(require_auth)) -> User:
        if current_user.role not in normalized:
            raise StructuredHTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient role permissions for this action",
                error_code="FORBIDDEN_ROLE",
            )
        return current_user

    return _dependency


def require_pharmacy_owner(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db),
) -> User:
    """Ensure the authenticated user holds pharmacy_owner role linked to a real pharmacy record."""
    if current_user.role != "pharmacy_owner":
        raise StructuredHTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pharmacy owner access required",
            error_code="FORBIDDEN_ROLE",
        )
    if not current_user.pharmacy_id:
        raise StructuredHTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No pharmacy assigned to this owner account",
            error_code="PHARMACY_UNASSIGNED",
        )
    pharmacy_exists = db.query(Pharmacy.id).filter(Pharmacy.id == current_user.pharmacy_id).first()
    if not pharmacy_exists:
        raise StructuredHTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Assigned pharmacy record not found",
            error_code="PHARMACY_NOT_FOUND",
        )
    return current_user


def require_pharmacy_ownership(pharmacy_id_param: str = "pharmacy_id") -> Callable[..., User]:
    """IDOR guard ensuring a pharmacy_owner can access only their own assigned pharmacy resource."""

    def _dependency(
        request: Request,
        current_user: User = Depends(require_pharmacy_owner),
    ) -> User:
        target_id = request.path_params.get(pharmacy_id_param)
        if target_id and current_user.pharmacy_id != target_id:
            raise StructuredHTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to access another pharmacy's data",
                error_code="FORBIDDEN_PHARMACY_OWNERSHIP",
            )
        return current_user

    return _dependency
