import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from pydantic import BaseModel
import httpx
from ..config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    COOKIE_NAME,
    COOKIE_SAMESITE,
    COOKIE_SECURE,
    ENABLE_DEMO_LOGIN,
    GOOGLE_CLIENT_ID,
    IS_PRODUCTION,
)
from ..database import get_db
from ..models import Pharmacy, User
from ..schemas import (
    AuthResponseSchema,
    DemoLoginRequest,
    UserLoginRequest,
    UserProfileSchema,
    UserRegisterRequest,
)
from ..security import (
    StructuredHTTPException,
    create_access_token,
    extract_token,
    get_current_user,
    hash_password,
    revoke_token_string,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["Auth"])

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _to_user_profile(user: User) -> UserProfileSchema:
    return UserProfileSchema(
        id=user.id,
        role=user.role,
        name=user.name,
        email=user.email,
        pharmacyId=user.pharmacy_id,
        pharmacyName=user.pharmacy_name,
    )


def _set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )


def _validate_password_strength(password: str) -> None:
    if len(password) < 8 or not any(c.isalpha() for c in password) or not any(c.isdigit() for c in password):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Password must be at least 8 characters and include both letters and numbers",
        )


@router.post("/register", response_model=AuthResponseSchema, status_code=status.HTTP_201_CREATED)
def register(request: UserRegisterRequest, response: Response, db: Session = Depends(get_db)):
    """Register a new patient or pharmacy owner with bcrypt-hashed password and HttpOnly JWT session."""
    clean_email = request.email.strip().lower()
    if not EMAIL_REGEX.match(clean_email):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Invalid email address format")

    _validate_password_strength(request.password)

    existing = db.query(User).filter(User.email == clean_email).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")

    pharmacy_id = None
    pharmacy_name = None

    if request.role == "pharmacy_owner":
        if not request.pharmacyName or not request.pharmacyAddress or not request.pharmacyArea:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Pharmacy name, address, and area are required for pharmacy owner registration",
            )
        if request.lat is None or request.lng is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Valid latitude and longitude coordinates are required for pharmacy registration",
            )

        pharmacy_id = f"pharm-{uuid.uuid4().hex[:12]}"
        pharmacy_name = request.pharmacyName.strip()
        pharmacy = Pharmacy(
            id=pharmacy_id,
            name=pharmacy_name,
            address=request.pharmacyAddress.strip(),
            area=request.pharmacyArea.strip(),
            distance=None,
            distance_text=None,
            rating=None,
            reviews_count=None,
            rating_source=None,
            verified=False,
            verification_status="pending",
            open_status=None,
            phone=(request.pharmacyPhone or "").strip() or None,
            coord_x=50.0,
            coord_y=50.0,
            lat=request.lat,
            lng=request.lng,
            data_source="pharmacy_portal",
            is_demo=False,
        )
        db.add(pharmacy)
        db.flush()

    user = User(
        id=f"usr-{uuid.uuid4().hex[:12]}",
        role=request.role,
        name=request.name.strip(),
        email=clean_email,
        password_hash=hash_password(request.password),
        pharmacy_id=pharmacy_id,
        pharmacy_name=pharmacy_name,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    _set_auth_cookie(response, token)
    return AuthResponseSchema(expiresIn=ACCESS_TOKEN_EXPIRE_MINUTES * 60, user=_to_user_profile(user))


@router.post("/login", response_model=AuthResponseSchema)
def login(request: UserLoginRequest, response: Response, db: Session = Depends(get_db)):
    """Authenticate an existing user by email and password, setting an HttpOnly JWT cookie."""
    clean_email = request.email.strip().lower()
    user = db.query(User).filter(User.email == clean_email).first()
    if not user or not user.is_active or not verify_password(request.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(user)
    _set_auth_cookie(response, token)
    return AuthResponseSchema(expiresIn=ACCESS_TOKEN_EXPIRE_MINUTES * 60, user=_to_user_profile(user))


@router.post("/demo-login", response_model=AuthResponseSchema)
def demo_login(request: DemoLoginRequest, response: Response, db: Session = Depends(get_db)):
    """Explicitly gated non-production demo login that issues a real JWT for seeded demo accounts."""
    if IS_PRODUCTION or not ENABLE_DEMO_LOGIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo login is disabled in production",
        )

    target_id = "user-owner-1" if request.role == "pharmacy_owner" else "user-patient-1"
    target_email = "rajesh@xyzpharmacy.com" if request.role == "pharmacy_owner" else "patient@medstash.local"
    user = (
        db.query(User)
        .filter(((User.email == target_email) | (User.id == target_id)), User.is_active == True)  # noqa: E712
        .first()
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Demo account is not seeded in this database",
        )

    token = create_access_token(user)
    _set_auth_cookie(response, token)
    return AuthResponseSchema(expiresIn=ACCESS_TOKEN_EXPIRE_MINUTES * 60, user=_to_user_profile(user))


@router.get("/me", response_model=UserProfileSchema)
def get_me(current_user: User = Depends(get_current_user)):
    """Return the authenticated user's profile."""
    return _to_user_profile(current_user)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """Revoke the active JWT on the server and clear the HttpOnly session cookie."""
    token = extract_token(request)
    if token:
        revoke_token_string(token, db)
    response.delete_cookie(
        key=COOKIE_NAME,
        path="/",
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
    )
    return {"message": "Signed out"}


@router.post("/logout-all")
def logout_all(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Increment token_version to invalidate all active sessions across devices."""
    current_user.token_version = int(getattr(current_user, "token_version", 0) or 0) + 1
    db.commit()
    token = extract_token(request)
    if token:
        revoke_token_string(token, db)
    response.delete_cookie(
        key=COOKIE_NAME,
        path="/",
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
    )
    return {"message": "Signed out from all devices"}


class GoogleOAuthRequest(BaseModel):
    idToken: str


@router.post("/google", response_model=AuthResponseSchema)
async def google_oauth_login(
    payload: GoogleOAuthRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    """Optional Google OAuth ID-token sign-in (returns 501 cleanly when GOOGLE_CLIENT_ID is unset)."""
    if not GOOGLE_CLIENT_ID:
        raise StructuredHTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Google OAuth is not configured on this server.",
            error_code="OAUTH_DISABLED",
        )

    id_token = (payload.idToken or "").strip()
    if not id_token:
        raise StructuredHTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Google ID token is required.",
            error_code="OAUTH_INVALID_TOKEN",
        )

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            verify_resp = await client.get(
                "https://oauth2.googleapis.com/tokeninfo",
                params={"id_token": id_token},
            )
    except Exception as exc:
        raise StructuredHTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not verify Google token right now.",
            error_code="OAUTH_UPSTREAM_ERROR",
        ) from exc

    if verify_resp.status_code != 200:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Google ID token.",
            error_code="OAUTH_INVALID_TOKEN",
        )

    claims = verify_resp.json()
    if claims.get("aud") != GOOGLE_CLIENT_ID or str(claims.get("email_verified")).lower() != "true":
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google token audience mismatch or unverified email.",
            error_code="OAUTH_INVALID_TOKEN",
        )

    email = str(claims.get("email") or "").strip().lower()
    if not email:
        raise StructuredHTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google token missing email claim.",
            error_code="OAUTH_INVALID_TOKEN",
        )

    user = db.query(User).filter(User.email == email).first()
    if not user:
        import secrets

        user = User(
            id=f"usr-{uuid.uuid4().hex[:12]}",
            role="patient",
            name=(claims.get("name") or email.split("@")[0]).strip()[:100],
            email=email,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            is_active=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not user.is_active:
        raise StructuredHTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is inactive.",
            error_code="ACCOUNT_INACTIVE",
        )

    token = create_access_token(user)
    _set_auth_cookie(response, token)
    return AuthResponseSchema(expiresIn=ACCESS_TOKEN_EXPIRE_MINUTES * 60, user=_to_user_profile(user))
