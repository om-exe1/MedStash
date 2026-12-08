import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from ..config import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    COOKIE_NAME,
    COOKIE_SAMESITE,
    COOKIE_SECURE,
    ENABLE_DEMO_LOGIN,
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
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be at least 8 characters and include both letters and numbers",
        )


@router.post("/register", response_model=AuthResponseSchema, status_code=status.HTTP_201_CREATED)
def register(request: UserRegisterRequest, response: Response, db: Session = Depends(get_db)):
    """Register a new patient or pharmacy owner with bcrypt-hashed password and HttpOnly JWT session."""
    clean_email = request.email.strip().lower()
    if not EMAIL_REGEX.match(clean_email):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid email address format")

    _validate_password_strength(request.password)

    existing = db.query(User).filter(User.email == clean_email).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")

    pharmacy_id = None
    pharmacy_name = None

    if request.role == "pharmacy_owner":
        if not request.pharmacyName or not request.pharmacyAddress or not request.pharmacyArea:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Pharmacy name, address, and area are required for pharmacy owner registration",
            )
        if request.lat is None or request.lng is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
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
