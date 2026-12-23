# MedStash — Factual Technical Reference for KIET MCA Project Report

> Read-only technical inventory compiled directly from workspace source files (`2026-12-22`).  
> Architecture: **React 18 + TypeScript + Vite + Tailwind CSS** frontend and **Python FastAPI + SQLAlchemy + SQLite/PostgreSQL** backend (deployed as Vite SPA + Vercel Python Serverless `/api/index.py`, with Render Blueprint support).

---

### 1. Project Overview & Identity

- **Project Name:** **MedStash** (package metadata name: `medfinder` v`0.1.0`; navbar sub-label: `PHARMACY NETWORK`; backend service title: `MedStash API` v`1.1.0` — *"MedStash — Neighborhood Medicine & Pharmacy Finder"*).
- **Tagline / Purpose:** *"Neighborhood Medicine & Pharmacy Finder — Search neighborhood pharmacy medicine stock availability, compare prices, and reserve online."* UI hero tagline: *"Verify nearby medicine stock. Reserve & pick up effortlessly."*
- **Problem Solved:** Helps patients locate nearby pharmacies stocking a required medication, distinguish between verified partner store inventory, unverified OpenStreetMap locations, and seeded academic demo stores, compare price/distance/freshness transparently, receive availability alerts, and place atomic 24-hour pickup holds (verified via QR/pass code at the pharmacy counter without prepayment). Enables pharmacy owners to publish verified counter stock, inspect audit history, record walk-in sales, and verify patient pickup passes.
- **Primary End-to-End User Workflow:**
  1. Patient visits `/` or `/search`, optionally detects live GPS or sets an area, and searches by medicine brand name, active salt/generic, category, or symptom/use.
  2. Patient views **Smart Pharmacy Comparison** or `/medicine/:id` (**Verified Store Stock** vs. **Unverified, Demo & Directory Pharmacies**) or inspects stores on `/map` (Leaflet + OpenStreetMap).
  3. Authenticated patient opens **Reservation Modal**, picks time slot and quantity (`1..min(10, stock)`), optionally previews an Rx image locally, and submits `POST /api/reservations` with a client `Idempotency-Key`.
  4. Backend atomically verifies & decrements `PharmacyStock.quantity`, records an `InventoryAuditLog`, generates a unique pickup pass (`RES-XXXXXX`) + `qr_token` (`MSQR-...`), and sends a `Notification`.
  5. Patient tracks the digital QR pass (`MEDSTASH:<code>:<token>`) on `/dashboard`, cancels (`PATCH .../status` restoring stock once) or presents it at the pharmacy.
  6. Pharmacy owner signs into `/pharmacy-dashboard` (alias `/owner`), scans/enters the QR/pass code (`POST /api/reservations/verify-qr`), completes dispensing (`Picked Up`, blocking duplicate scans), manages live inventory, and audits all changes.
- **Live / GitHub / Deployment References:**
  - **GitHub Remote (`origin`):** `https://github.com/om-exe1/MedStash.git`
  - **Live Vercel URL:** `https://med-stash-delta.vercel.app` (verified in GitHub repository `homepageUrl`; legacy README commit `9faf170` cleared an older URL `https://medstash-five.vercel.app` from `README.md`)
  - **Local Dev URLs (`README.md`, `vite.config.ts`, `backend/run.py`):** Frontend `http://localhost:5173`, Backend `http://127.0.0.1:8000` (Swagger `/docs`, ReDoc `/redoc`).

---

### 2. Clean Folder Structure

```text
MedStash/
├── api/
│   └── index.py                         # Vercel Python Serverless Function entrypoint exporting FastAPI `app`
├── backend/
│   ├── app/
│   │   ├── routers/
│   │   │   ├── alerts.py                # Saved medicines, alert preferences, stock alert dispatcher
│   │   │   ├── analytics.py             # Pharmacy owner operational KPI summary (/api/analytics/summary)
│   │   │   ├── auth.py                  # Register, login, demo-login, /me, logout (HttpOnly JWT + jti revocation)
│   │   │   ├── medicines.py             # Catalog search, detail lookup, owner medicine creation
│   │   │   ├── notifications.py         # User-scoped notifications list & mark-read
│   │   │   ├── pharmacies.py            # DB/OSM pharmacy discovery, smart compare, audit-history, freshness, stock CRUD
│   │   │   └── reservations.py          # Atomic holds, idempotency, QR/code verify, status transitions, cancel restore
│   │   ├── services/
│   │   │   ├── __init__.py
│   │   │   └── freshness.py             # Stock freshness tiering (fresh/recent/aging/stale/demo) & audit log writer
│   │   ├── config.py                    # Env config, JWT settings, cookie policy, CORS, Vercel/Postgres DB URL normalization
│   │   ├── database.py                  # SQLAlchemy engine, SQLite WAL pragmas, idempotent schema migrations
│   │   ├── main.py                      # FastAPI app, lifespan seeding, CORS middleware, 500 JSON handler, /api/health
│   │   ├── models.py                    # 10 SQLAlchemy ORM models & DB Check/Unique constraints
│   │   ├── schemas.py                   # Pydantic v2 request/response CamelCase schemas
│   │   ├── security.py                  # bcrypt hashing, HS256 JWT issue/decode, token revocation, RBAC dependencies
│   │   └── seed.py                      # Initial catalog (8 medicines), 5 clearly marked demo stores, demo users, seed hold
│   ├── scripts/
│   │   └── migrate_sqlite_to_postgres.py # Idempotent zero-data-loss SQLite -> PostgreSQL migration CLI
│   ├── tests/
│   │   └── test_api.py                  # 18 automated pytest functional, security, concurrency & migration tests
│   ├── .env.example                     # Backend env variable template (names/sample placeholders only)
│   ├── expand_medicines.py              # Standalone historical 120-medicine catalog seeding helper
│   ├── seed_massive_medicines.py        # Standalone historical JSON catalog seeding helper
│   ├── requirements.txt                 # Backend Python dependencies (including uvicorn & pytest)
│   └── run.py                           # Local Uvicorn dev runner with hot reload
├── docs/                                # Academic project PDFs, DOCX synopses, and PPTX presentation
├── src/
│   ├── components/
│   │   ├── hero/
│   │   │   ├── Hero3DScene.tsx          # Lazy-loaded Three.js WebGL 3D network/capsule scene
│   │   │   ├── Hero3DShowcase.tsx       # WebGL capability/reduced-motion guard & live KPI overlay
│   │   │   └── HeroFallbackIllustration.tsx # Lightweight SVG/CSS fallback when WebGL/motion disabled
│   │   ├── ui/
│   │   │   ├── Badge.tsx                # Rx/OTC, Verification, Stock, Freshness & Reservation status badges
│   │   │   ├── DialogModal.tsx          # Accessible HTML `<dialog>` top-layer modal wrapper
│   │   │   ├── PerspectiveCard.tsx      # Motion + mouse-tilt 3D perspective card & section reveal
│   │   │   ├── ReservationQrCode.tsx    # Client-side QR code renderer via `qrcode`
│   │   │   └── StateViews.tsx           # Skeleton loaders, EmptyState, and ErrorState components
│   │   ├── Navbar.tsx                   # Responsive sticky navigation, GPS trigger, role badges, mobile menu
│   │   ├── PharmacyCard.tsx             # Store card with verification, freshness, directions & reserve trigger
│   │   ├── ReservationModal.tsx         # Authenticated reservation dialog + Rx preview + Idempotency-Key + QR pass
│   │   ├── SearchBox.tsx                # Autocomplete medicine/salt/symptom search dropdown
│   │   └── ToastContainer.tsx           # Dismissible notification toasts
│   ├── context/
│   │   └── AppContext.tsx               # Central React Context state for auth, catalog, stores, holds, alerts, location
│   ├── data/
│   │   └── mockData.ts                  # Legacy unimported 120-medicine / mock array (retained only as static file)
│   ├── pages/
│   │   ├── Dashboard.tsx                # Patient dashboard (Reservations, QR pass modal, Saved Meds, Alerts)
│   │   ├── Home.tsx                     # Landing page with 3D hero, category grid, featured medicines & safety pillars
│   │   ├── LoginPage.tsx                # Credential login, patient/owner registration, gated academic demo sign-in
│   │   ├── MapPage.tsx                  # Interactive Leaflet map, GPS/radius/area search (OSM Overpass/Nominatim)
│   │   ├── MedicineDetails.tsx          # Clinical reference card, generic salt banner, Verified vs Demo/OSM stores
│   │   ├── PharmacyOwnerDashboard.tsx   # Inventory management, QR/camera pickup verification, walk-in sales, audit log
│   │   └── SearchPage.tsx               # Search, filters, and backend Smart Pharmacy Comparison sorting view
│   ├── services/
│   │   └── api.ts                       # Typed fetch client, timeout/abort handling, ApiError mapping, 401 session event
│   ├── types/
│   │   └── domain.ts                    # Shared TypeScript interfaces matching backend CamelCase schemas
│   ├── App.tsx                          # BrowserRouter routes, ProtectedRoute RBAC guard, ConnectionBanner, Footer
│   ├── index.css                        # Design system CSS tokens, utility classes, top-layer dialog styles
│   └── main.tsx                         # React DOM root + BrowserRouter mount
├── .env.example                         # Frontend Vite env template
├── .vercelignore                        # Excludes Windows venv, local DB, docs, and tests from Vercel serverless
├── DEPLOYMENT.md                        # Vercel + Render + SQLite-to-PostgreSQL migration instructions
├── index.html                           # Root HTML loading Plus Jakarta Sans font
├── package.json                         # Frontend dependencies & npm scripts
├── postcss.config.js                    # PostCSS + Tailwind pipeline
├── push_to_github.bat                   # Windows helper script for git push origin main
├── render.yaml                          # Render Blueprint (FastAPI web service + PostgreSQL DB)
├── requirements.txt                     # Root Python runtime dependencies for Vercel `@vercel/python`
├── start_all.bat / start_backend.bat    # Windows local startup batch scripts
├── tailwind.config.js                   # Custom navy, clinical blue, surface tokens & shadows
├── tsconfig.json / tsconfig.node.json   # Strict TypeScript compiler configurations
├── vercel.json                          # Vercel serverless includeFiles, /api & SPA rewrites, security headers
└── vite.config.ts                       # Vite 6 dev server + `/api` -> `http://127.0.0.1:8000` proxy
```

---

### 3. Tech Stack & Exact Package Versions

| Layer | Packages & Exact Versions | Actual Purpose in Code |
| :--- | :--- | :--- |
| **Frontend Core & UI** | `react` `^18.3.1`, `react-dom` `^18.3.1`, `tailwindcss` `^3.4.16`, `motion` `^11.15.0` | Component rendering (`StrictMode`), healthcare design system utility CSS, reduced-motion-aware reveals & `PerspectiveCard` interactions |
| **Routing / Icons / State** | `react-router-dom` `^6.28.0`, `lucide-react` `^0.468.0`, React Context (`AppContext.tsx`) | Client-side routing (`Routes`, `ProtectedRoute`, `NavLink`), healthcare/UI icons, centralized client state & auth session hydration |
| **Maps / External SDKs** | `leaflet` `^1.9.4`, `three` `^0.187.0`, `qrcode` `^1.5.4` | Interactive store map (`L.map`, OpenStreetMap raster tiles), lazy-loaded WebGL 3D Hero (`Hero3DScene.tsx`), digital pickup QR canvas generation (`ReservationQrCode.tsx`), plus browser `BarcodeDetector` & `navigator.geolocation` |
| **Backend Framework** | `fastapi>=0.115.0`, `uvicorn[standard]>=0.30.0` (declared in `backend/requirements.txt`) | Modular REST API (`APIRouter`), ASGI lifespan seeding, OpenAPI/Swagger (`/docs`), global unhandled `500` JSON exception handler |
| **Database / ODM** | `sqlalchemy>=2.0.30`, `psycopg[binary]>=3.2.0`, SQLite (Python stdlib `sqlite3`) | Declarative ORM (`models.py`), transactional atomic `UPDATE` queries, SQLite WAL + foreign keys locally/ephemerally, PostgreSQL `postgresql+psycopg://` pool support (`pool_pre_ping=True`) |
| **Auth & Security** | `PyJWT>=2.9.0`, `bcrypt>=4.2.0` | Password hashing & verification (`bcrypt.gensalt` / `checkpw`), `HS256` JWT creation/decoding with `jti` claims, server-side `RevokedToken` table, `HttpOnly` session cookies + `Bearer` header support |
| **Validation / Utilities** | `pydantic>=2.7.0`, `python-multipart>=0.0.9`, `httpx>=0.28.0`, `python-dotenv>=1.0.0`, `pytest>=8.0.0` | CamelCase request/response validation & bounds (`Field`), async Overpass API / Nominatim geocoding client (`httpx.AsyncClient`), `.env` loading, automated API/security test suite (`TestClient`) |
| **Dev / Build Tools** | `typescript` `^5.6.3`, `vite` `^6.0.5`, `@vitejs/plugin-react` `^4.3.4`, `autoprefixer` `^10.4.20`, `postcss` `^8.4.49`, `@types/react` `^18.3.12`, `@types/react-dom` `^18.3.1`, `@types/leaflet` `^1.9.22`, `@types/three` `^0.187.0`, `@types/qrcode` `^1.5.6` | Strict TypeScript checking (`tsc --noEmit`), Vite bundling & chunk splitting (`Hero3DScene` lazy chunk), `/api` local dev proxy, CSS vendor prefixing |
| **Cloud / Deployment Config** | `vercel.json`, `api/index.py`, `requirements.txt`, `.vercelignore`, `render.yaml`, `DEPLOYMENT.md` | Combined Vite static SPA + `@vercel/python` FastAPI serverless deployment on Vercel (`med-stash-delta.vercel.app`) and Render web service + managed PostgreSQL Blueprint |

*Note: No Express, Mongoose, MongoDB, Mapbox, Redux, Zustand, ESLint, Prettier, or Vitest packages/configs are present in this codebase.*

---

### 4. User Roles, Features & Key Technical Highlights

#### Exact Roles Defined in Schema & Middleware
1. **Unauthenticated Visitor / Guest (`currentUser === null`):** Public read access to `/api/health`, `/api/medicines*`, `/api/pharmacies`, `/api/pharmacies/nearby`, `/api/pharmacies/compare`, `/api/pharmacies/search-area`, `/api/pharmacies/{id}/freshness`, `/api/pharmacies/{id}`. Blocked from `/api/reservations*`, `/api/notifications*`, `/api/alerts*`, `/api/analytics*`, inventory mutation, and protected dashboards (`/dashboard`, `/pharmacy-dashboard`).
2. **Patient (`role == "patient"`):** Authenticated via `get_current_user` ([security.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/security.py)).
   - Create reservations with `Idempotency-Key` & view QR digital pickup passes (`RES-...`, `MEDSTASH:<code>:<token>`).
   - Cancel active holds (`Confirmed` / `Ready for pickup` -> `Cancelled`) or delete non-picked-up holds, triggering automatic atomic stock restoration.
   - Manage Saved Medicines (`/api/alerts/saved`), Availability Alert preferences (`notifyRestock`, `notifyLowStock`, `notifyPriceDrop`, `verifiedStoresOnly`), and read/clear in-app Notifications (`/api/notifications`).
   - Blocked (`403 Forbidden`) from pharmacy-owner inventory, analytics, audit-history, QR verification, and catalog creation endpoints.
3. **Pharmacy Owner (`role == "pharmacy_owner"`):** Enforced via `require_pharmacy_owner` ([security.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/security.py)), requiring `pharmacy_id` linked to an existing `Pharmacy` record.
   - Register a new store with address/area/coordinates (created as `verified=False, verification_status="pending", is_demo=False`).
   - Manage store stock status (`Available`/`Low stock`/`Out of stock`), quantities, and debounced/blur-committed counter prices (`PUT/POST /api/pharmacies/{pharmacy_id}/inventory/{medicine_id}`), restricted strictly to `current_user.pharmacy_id`.
   - Create new catalog medicines (`POST /api/medicines`).
   - Verify & dispense patient reservations via camera QR scan (`BarcodeDetector`) or manual code entry (`POST /api/reservations/verify-qr`, `GET /api/reservations/verify/{code}`) with duplicate-dispense conflict protection (`409`).
   - Transition owned store reservation statuses (`Confirmed -> Ready for pickup -> Picked Up / Cancelled`).
   - Record counter walk-in sales (`POST /api/reservations` scoped to own `pharmacy_id`), view store KPI analytics (`/api/analytics/summary`), and filter immutable stock audit logs (`/api/pharmacies/{pharmacy_id}/audit-history`).

#### 3 Notable Engineering / Technical Highlights in Code
1. **Atomic Conditional SQL Updates & Anti-Oversell Idempotency ([reservations.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/routers/reservations.py)):** Reservation creation uses a guarded conditional `UPDATE pharmacy_stock SET quantity = quantity - :qty WHERE ... AND quantity >= :qty` (preventing concurrent overselling verified by `ThreadPoolExecutor` concurrency test), user-scoped `Idempotency-Key` deduplication (`{user.id}:{raw_key}`), server-authoritative pricing from DB `PharmacyStock.price` (ignoring client prices), and single-execution stock restoration (`db.expire(stock_before)`) guarded by `Reservation.status == old_status` and `verified_at.is_(None)`.
2. **Honest Clinical Data & Freshness / Provenance Pipeline ([pharmacies.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/routers/pharmacies.py), [freshness.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/services/freshness.py)):** `/nearby` and `/search-area` query OpenStreetMap Overpass API (with Nominatim fallback) in **strictly read-only mode** (`dataSource="openstreetmap"`, `verified=False`, `rating=None`, `inventory={}`), never fabricating store names, ratings, or fake stock; `compute_stock_freshness` classifies age into `fresh` (<=15m verified only marked `isLive=True`), `recent`, `aging`, `stale`, `demo`, or `unknown`.
3. **Performance-Guarded 3D Healthcare UI & Dual-Target Deployment ([Hero3DShowcase.tsx](file:///c:/Users/ASUS/Desktop/MedStash/src/components/hero/Hero3DShowcase.tsx), [api/index.py](file:///c:/Users/ASUS/Desktop/MedStash/api/index.py)):** `Hero3DScene` (`536.16 kB` Three.js chunk) is code-split via `React.lazy`, skipped when `prefers-reduced-motion: reduce`, `hardwareConcurrency <= 2`, or WebGL is unsupported (falling back to `HeroFallbackIllustration.tsx`); meanwhile the Python backend supports both local/ephemeral Vercel `/tmp/medstash.db` serverless execution and PostgreSQL via normalized `DATABASE_URL` + zero-data-loss migration CLI.

---

### 5. Database Models / Collections (ER & Schema Specs)

ORM Framework: **SQLAlchemy 2.0 Declarative ORM** (`backend/app/models.py`). Note: SQLAlchemy models do not use Mongoose `timestamps: true`; timestamp columns (`created_at`, `created_at_dt`, `last_updated_at`, `updated_at`, `verified_at`, `revoked_at`) are explicitly declared where needed using `utc_now()` (`datetime.now(timezone.utc)`).

#### Model 1: `Medicine` — Table: `medicines`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required (`nullable=False` PK) | Primary Key, Index | URL slug identifier (e.g. `dolo-650`) |
| `name` | `String` | Required | Index | Brand/display medicine name |
| `generic` | `String` | Required | Index | Generic / active salt composition |
| `form` | `String` | Required | — | Dosage form (e.g. `Tablet`, `Gel`) |
| `strength` | `String` | Required | — | Strength/pack size label (e.g. `650 mg`) |
| `category` | `String` | Required | Index | Therapeutic category |
| `prescription_required` | `Boolean` | Optional / `False` | — | Whether `Rx` prescription is required |
| `base_price` | `Float` | Required | — | Reference unit price (INR `₹`) |
| `description` | `Text` | Required | — | Summary description |
| `uses` | `JSON` | Optional / `[]` (`list`) | — | Array of primary indication strings |
| `dosage` | `Text` | Required | — | Dosage instruction string |
| `side_effects` | `JSON` | Optional / `[]` (`list`) | — | Array of side effect strings |
| `storage` | `String` | Required | — | Storage condition text |
| `popular` | `Boolean` | Optional / `False` | — | Featured/popular catalog flag |

#### Model 2: `Pharmacy` — Table: `pharmacies`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required | Primary Key, Index | Store identifier (`pharm-...` or seeded slug) |
| `name` | `String` | Required | Index | Store display name |
| `address` | `String` | Required | — | Street address |
| `area` | `String` | Required | Index | Locality / neighborhood |
| `distance` | `Float` | Nullable | — | Precomputed distance if stored (`None` by default) |
| `distance_text` | `String` | Nullable | — | Formatted distance text |
| `rating` | `Float` | Nullable | — | Verified rating (`None` if unavailable) |
| `reviews_count` | `Integer` | Nullable | — | Review count (`None` if unavailable) |
| `rating_source` | `String` | Nullable | — | Source of store rating |
| `verified` | `Boolean` | Required / `False` | — | Verified partner flag |
| `verification_status` | `String` | Required / `"unverified"` | Enum: `verified \| pending \| unverified \| demo` | Store verification state |
| `open_status` | `String` | Nullable | — | Opening hours string |
| `phone` | `String` | Nullable | — | Store phone number |
| `coord_x` / `coord_y` | `Float` | Optional / `50.0` | — | Legacy 2D map coordinates (`0..100`) |
| `lat` / `lng` | `Float` | Nullable | — | WGS84 geographic latitude / longitude |
| `data_source` | `String` | Required / `"pharmacy_portal"` | Enum comment: `openstreetmap \| pharmacy_portal \| demo_seed` | Origin of pharmacy record |
| `is_demo` | `Boolean` | Required / `False` | Index | Marks seeded academic demo stores |
| `last_updated_at` | `DateTime(tz)` | Nullable / `utc_now` | — | Last store inventory/profile activity timestamp |

#### Model 3: `PharmacyStock` — Table: `pharmacy_stock`
*Constraints:* `UniqueConstraint("pharmacy_id", "medicine_id", name="uq_pharmacy_medicine")`, `CheckConstraint("quantity IS NULL OR quantity >= 0")`, `CheckConstraint("price IS NULL OR price > 0")`.

| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `Integer` | Required (auto-increment) | Primary Key | Surrogate row ID |
| `pharmacy_id` | `String` | Required | Index, FK -> `pharmacies.id` (`CASCADE`) | Owning pharmacy |
| `medicine_id` | `String` | Required | Index, FK -> `medicines.id` (`CASCADE`) | Stocked medicine |
| `status` | `String` | Required / `"Unknown"` | Enum: `Available \| Low stock \| Out of stock \| Unknown` | Current availability tier |
| `quantity` | `Integer` | Nullable | `>= 0` constraint | Available counter units |
| `price` | `Float` | Nullable | `> 0` constraint | Authoritative store price (INR `₹`) |
| `last_updated` | `String` | Required / `"Unknown"` | — | Human-readable timestamp label |
| `last_updated_at` | `DateTime(tz)` | Nullable / `utc_now` | — | Authoritative UTC update timestamp |
| `inventory_verified` | `Boolean` | Required / `False` | — | Non-demo live portal verification flag |
| `inventory_verification_status` | `String` | Required / `"unverified"` | Enum: `verified \| owner_reported \| unverified \| demo` | Stock verification tier |
| `data_source` | `String` | Required / `"pharmacy_portal"` | Enum: `pharmacy_portal \| demo_seed` | Record feed origin |
| `update_source` | `String` | Required / `"pharmacy_portal"` | `owner_manual_update \| reservation_hold \| ...` | Last mutation trigger |
| `is_demo` | `Boolean` | Required / `False` | — | Marks seeded demonstration inventory |

#### Model 4: `Reservation` — Table: `reservations`
*Constraints:* `quantity > 0`, `unit_price > 0`, `total_price > 0`.

| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required | Primary Key, Index | Reservation UUID slug (`res-...`) |
| `code` | `String` | Required | Unique, Index | Human-readable pass code (`RES-XXXXXX`) |
| `qr_token` | `String` | Nullable | Unique, Index | QR secret token (`MSQR-...`) |
| `idempotency_key` | `String` | Nullable | Unique, Index | User-scoped idempotency key (`{user_id}:{key}`) |
| `user_id` | `String` | Nullable | Index, FK -> `users.id` (`SET NULL`) | Creating patient/owner user |
| `verified_at` | `DateTime(tz)` | Nullable | — | Pickup dispensing verification timestamp |
| `verified_by_user_id` | `String` | Nullable | FK -> `users.id` (`SET NULL`) | Pharmacy owner who verified pickup |
| `medicine_id` | `String` | Required | FK -> `medicines.id` | Reserved medicine ID |
| `medicine_name` / `medicine_strength` | `String` | `name` Required / `strength` `""` | — | Snapshot of medicine identity at booking |
| `pharmacy_id` | `String` | Required | Index, FK -> `pharmacies.id` | Target pharmacy ID |
| `pharmacy_name` / `pharmacy_address` / `pharmacy_phone` | `String` | `name` Required / others `""` | — | Snapshot of store identity at booking |
| `unit_price` / `total_price` | `Float` | Required | `> 0` constraints | Server-computed counter unit & total price |
| `quantity` | `Integer` | Optional / `1` | `> 0` constraint (`1..10` API) | Reserved units |
| `created_at` / `pickup_deadline` | `String` | Required | — | Formatted booking & +24h expiry strings |
| `created_at_dt` / `expires_at_dt` | `DateTime(tz)` | Nullable / `utc_now` | `created_at_dt` Indexed | UTC booking & expiry timestamps |
| `patient_name` / `patient_phone` | `String` | `name` Required / `phone` `""` | — | Pickup recipient details |
| `time_slot` | `String` | Optional / `"Today afternoon"` | — | Requested pickup window |
| `status` | `String` | Optional / `"Confirmed"` | Enum: `Confirmed \| Ready for pickup \| Picked Up \| Cancelled` | Lifecycle state |

#### Model 5: `User` — Table: `users`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required | Primary Key, Index | User ID (`usr-...` / demo ID) |
| `role` | `String` | Required | Enum: `patient \| pharmacy_owner` | RBAC account role |
| `name` | `String` | Required | — | Full display name |
| `email` | `String` | Required | Unique, Index | Lowercased email address |
| `password_hash` | `String` | Required | — | bcrypt hash string |
| `pharmacy_id` | `String` | Nullable | FK -> `pharmacies.id` (`SET NULL`) | Associated pharmacy for owners |
| `pharmacy_name` | `String` | Nullable | — | Cached store name |
| `is_active` | `Boolean` | Required / `True` | — | Account active status |
| `created_at` | `DateTime(tz)` | Nullable / `utc_now` | — | UTC registration timestamp |

#### Model 6: `Notification` — Table: `notifications`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required | Primary Key, Index | Notification ID (`notif-...`) |
| `user_id` | `String` | Nullable | Index, FK -> `users.id` (`CASCADE`) | Recipient user |
| `category` | `String` | Required / `"system"` | Enum: `availability_alert \| reservation \| system` | Notification category |
| `medicine_id` | `String` | Nullable | FK -> `medicines.id` (`SET NULL`) | Optional related medicine |
| `pharmacy_id` | `String` | Nullable | FK -> `pharmacies.id` (`SET NULL`) | Optional related pharmacy |
| `title` / `message` / `time` | `String` | Required | — | Display title, body & formatted timestamp |
| `created_at_dt` | `DateTime(tz)` | Nullable / `utc_now` | Index | UTC sort timestamp |
| `read` | `Boolean` | Optional / `False` | — | Unread/read flag |

#### Model 7: `SavedMedicine` — Table: `saved_medicines`
*Constraints:* `UniqueConstraint("user_id", "medicine_id", name="uq_saved_user_medicine")`.

| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required | Primary Key, Index | Watchlist entry ID (`saved-...`) |
| `user_id` | `String` | Required | Index, FK -> `users.id` (`CASCADE`) | Subscribing user |
| `medicine_id` | `String` | Required | Index, FK -> `medicines.id` (`CASCADE`) | Saved medicine |
| `alert_enabled` | `Boolean` | Required / `True` | — | Toggle for stock alerts on this item |
| `created_at` | `DateTime(tz)` | Required / `utc_now` | — | UTC save timestamp |

#### Model 8: `AlertPreference` — Table: `alert_preferences`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `user_id` | `String` | Required | Primary Key, FK -> `users.id` (`CASCADE`) | 1:1 user alert configuration |
| `in_app_alerts_enabled` | `Boolean` | Required / `True` | — | Master alert toggle |
| `notify_restock` | `Boolean` | Required / `True` | — | Trigger when out-of-stock/unknown becomes available |
| `notify_low_stock` | `Boolean` | Required / `False` | — | Trigger on drop from `Available` to `Low stock` |
| `notify_price_drop` | `Boolean` | Required / `False` | — | Trigger when price decreases while in stock |
| `verified_stores_only` | `Boolean` | Required / `True` | — | Filter alerts to verified non-demo stores |
| `updated_at` | `DateTime(tz)` | Required / `utc_now` | — | Last preference modification |

#### Model 9: `RevokedToken` — Table: `revoked_tokens`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `jti` | `String` | Required | Primary Key, Index | Revoked JWT unique ID claim |
| `expires_at` | `DateTime(tz)` | Required | Index | Token expiry used for automatic pruning |
| `revoked_at` | `DateTime(tz)` | Required / `utc_now` | — | Sign-out revocation time |

#### Model 10: `InventoryAuditLog` — Table: `inventory_audit_logs`
| Field Name | Data Type | Required / Default | Key / Index / Ref / Enum | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `String` | Required | Primary Key, Index | Audit ID (`audit-...`) |
| `pharmacy_id` | `String` | Required | Index, FK -> `pharmacies.id` (`CASCADE`) | Audited pharmacy |
| `medicine_id` | `String` | Required | Index, FK -> `medicines.id` (`CASCADE`) | Audited medicine |
| `changed_by_user_id` | `String` | Nullable | Index, FK -> `users.id` (`SET NULL`) | Actor user ID |
| `changed_by_name` / `changed_by_role` | `String` | Required / `"System"`, `"system"` | — | Actor display name & role snapshot |
| `update_source` | `String` | Required / `"pharmacy_portal"` | — | Change trigger source code |
| `old_status` / `new_status` | `String` | `old` Nullable / `new` Required | — | Availability state transition |
| `old_quantity` / `new_quantity` | `Integer` | Nullable | — | Stock unit delta |
| `old_price` / `new_price` | `Float` | Nullable | — | Price delta |
| `note` | `String` | Nullable | — | Contextual note (e.g. `Reserved 2x (RES-...)`) |
| `created_at` | `DateTime(tz)` | Required / `utc_now` | Index | Chronological UTC timestamp |

#### Relationships & Cardinalities
- **`Pharmacy` 1 : N `PharmacyStock` N : 1 `Medicine` (M:N Pharmacy–Medicine Stock Association via `pharmacy_stock`, unique per `(pharmacy_id, medicine_id)`).**
- **`User` 1 : 1 `AlertPreference`** (`alert_preferences.user_id` is both PK and FK to `users.id`).
- **`User` 1 : N `SavedMedicine` N : 1 `Medicine` (M:N User–Medicine Watchlist via `saved_medicines`, unique per `(user_id, medicine_id)`).**
- **`Pharmacy` 1 : N `User` (optional association for `pharmacy_owner` via `users.pharmacy_id`).**
- **`User` 1 : N `Reservation`** (creator via `user_id`; staff verifier via `verified_by_user_id`), **`Pharmacy` 1 : N `Reservation`**, **`Medicine` 1 : N `Reservation`**.
- **`User` 1 : N `Notification`** (optionally linked to `Medicine` and `Pharmacy`).
- **`Pharmacy` 1 : N `InventoryAuditLog`**, **`Medicine` 1 : N `InventoryAuditLog`**, **`User` 1 : N `InventoryAuditLog`**.
- **`RevokedToken`:** Standalone security blacklist table (`0` FKs).

---

### 6. Core Data Flows & Primary Lifecycle (for DFDs)

- **External Actors:** Patient (`patient`), Pharmacy Owner (`pharmacy_owner`), Unauthenticated Visitor, OpenStreetMap Overpass & Nominatim APIs (external read-only geospatial data sources).
- **6 Core System Processes & Data Stores:**
  - *Processes:* **P1** Authentication & Session Governance (`auth.py`, `security.py`), **P2** Medicine & Geospatial Pharmacy Discovery (`medicines.py`, `pharmacies.py`), **P3** Inventory Management & Audit Logging (`pharmacies.py`, `freshness.py`), **P4** Atomic Reservation & Stock Locking (`reservations.py`), **P5** QR Pickup Verification & State Transitions (`reservations.py`), **P6** Watchlist & Availability Alert Dispatch (`alerts.py`, `notifications.py`).
  - *Data Stores:* **D1** `users` & `revoked_tokens`, **D2** `medicines`, **D3** `pharmacies` & `pharmacy_stock`, **D4** `reservations`, **D5** `inventory_audit_logs`, **D6** `saved_medicines`, `alert_preferences`, & `notifications`.
- **Primary Lifecycle — Atomic Medicine Reservation, QR Verification & Cancellation:**
  1. **UI Action (`ReservationModal.tsx`):** User submits quantity (`1..maxAllowedQty`), patient name/phone, and pickup slot; component guards duplicate clicks (`submitLockRef`) and sends `POST /api/reservations` with `Idempotency-Key` header (`credentials: "include"`).
  2. **Auth & Validation (`security.py`, `schemas.py`):** `get_current_user` extracts JWT from cookie/Bearer, checks `RevokedToken` and active user; Pydantic validates `ReservationCreate` (ignoring any tampered price fields). Owners are blocked (`403`) if targeting another store.
  3. **Idempotency Check (`reservations.py`):** Checks `Reservation.idempotency_key == f"{user.id}:{raw_key}"`; returns existing hold cleanly on retry.
  4. **Atomic DB Write & Price Calculation:** Verifies `Pharmacy` & `Medicine` (`404`), executes conditional `UPDATE pharmacy_stock SET quantity = quantity - :qty WHERE ... AND quantity >= :qty`; on `0` updated rows rolls back (`404` unstocked / `409` out of stock or insufficient stock). Authoritative `unit_price = round(stock.price, 2)` and `total_price = round(unit_price * qty, 2)` are computed server-side, stock status is re-derived (`Available` >=5, `Low stock` 1..4, `Out of stock` 0), `InventoryAuditLog` + `Reservation` (`status="Confirmed"`, unique `RES-XXXXXX`, `MSQR-...` `qr_token`, 24h `expires_at_dt`) + `Notification` are committed in one transaction.
  5. **UI Update (`AppContext.tsx`, `ReservationModal.tsx`):** Receives `201 Created`, shows QR pass (`ReservationQrCode`), refreshes pharmacies, reservations, and notifications.
  6. **Pickup / Cancellation Transitions (`ALLOWED_TRANSITIONS`):**
     - `Confirmed` -> `{Ready for pickup, Picked Up, Cancelled}`
     - `Ready for pickup` -> `{Picked Up, Cancelled}`
     - `Picked Up` -> `{}` (terminal; `POST /api/reservations/verify-qr` sets `verified_at` atomically & blocks duplicate pickup with `409 Conflict` / `alreadyVerified: true`)
     - `Cancelled` -> `{}` (terminal; `_restore_stock_once` increments `PharmacyStock.quantity` exactly once inside an atomic `WHERE status == old_status` update and logs `reservation_cancel_restore` in `inventory_audit_logs`).

---

### 7. Complete Backend REST API Endpoints

Prefix / Mounting: Routes registered on `app` in [backend/app/main.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/main.py) (and wrapped for Vercel at `/api/*` via [api/index.py](file:///c:/Users/ASUS/Desktop/MedStash/api/index.py)).

| HTTP Method | Full Route Path | Access Role / Auth | Request (Body/Params/Query) | Success/Error Status Codes & Key Message | Controller File & Function |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/`, `/api`, `/api/`, `/api/health` | Public | None | `200` `{status:"online", demoMode, demoLoginEnabled, storageBackend, ...}` | `main.py` -> `health_check` |
| `POST` | `/api/auth/register` | Public | Body: `UserRegisterRequest` (`role`, `name`, `email`, `password`, owner pharmacy fields) | `201` `AuthResponseSchema` + `Set-Cookie`; `422` email/password/owner field validation; `409` `"An account with this email already exists"` | `routers/auth.py` -> `register` |
| `POST` | `/api/auth/login` | Public | Body: `UserLoginRequest` (`email`, `password`) | `200` `AuthResponseSchema` + `Set-Cookie`; `401` `"Invalid email or password"`; `422` schema error | `routers/auth.py` -> `login` |
| `POST` | `/api/auth/demo-login` | Public (disabled in prod) | Body: `DemoLoginRequest` (`role`) | `200` `AuthResponseSchema` + `Set-Cookie`; `403` `"Demo login is disabled in production"`; `404` `"Demo account is not seeded in this database"` | `routers/auth.py` -> `demo_login` |
| `GET` | `/api/auth/me` | Authenticated | Cookie or `Bearer` JWT | `200` `UserProfileSchema`; `401` `"Authentication required"` / `"Session expired..."` / `"Session has been signed out"` | `routers/auth.py` -> `get_me` |
| `POST` | `/api/auth/logout` | Public / Optional JWT | Cookie or `Bearer` JWT | `200` `{"message": "Signed out"}` (revokes `jti` if valid & deletes cookie) | `routers/auth.py` -> `logout` |
| `GET` | `/api/medicines` | Public | Query: `q?`, `category?`, `popular?` | `200` `List[MedicineSchema]` | `routers/medicines.py` -> `get_medicines` |
| `POST` | `/api/medicines` | `pharmacy_owner` | Body: `MedicineCreate` | `201` `MedicineSchema`; `401`/`403`; `422` validation | `routers/medicines.py` -> `create_medicine` |
| `GET` | `/api/medicines/{medicine_id}` | Public | Path: `medicine_id` | `200` `MedicineSchema`; `404` `"Medicine not found"` | `routers/medicines.py` -> `get_medicine_by_id` |
| `GET` | `/api/pharmacies` | Public | Query: `lat?`, `lng?`, `include_demo?` | `200` `List[PharmacySchema]`; `422` invalid coords | `routers/pharmacies.py` -> `get_pharmacies` |
| `GET` | `/api/pharmacies/nearby` | Public | Query: `lat`, `lng`, `radius=5`, `include_osm=true`, `include_demo?` | `200` `List[PharmacySchema]`; `422` missing/invalid bounds | `routers/pharmacies.py` -> `get_nearby_pharmacies` |
| `GET` | `/api/pharmacies/compare` | Public | Query: `medicine_id`, `lat?`, `lng?`, `max_distance?`, `sort_by=smart`, `in_stock_only=false`, `verified_only=false`, `include_demo?` | `200` `PharmacyComparisonResponseSchema`; `404` `"Medicine not found"`; `422` validation | `routers/pharmacies.py` -> `compare_pharmacies_for_medicine` |
| `GET` | `/api/pharmacies/search-area` | Public | Query: `q`, `radius=10`, `include_osm=true`, `include_demo?` | `200` `List[PharmacySchema]`; `422` empty `q` | `routers/pharmacies.py` -> `search_area_pharmacies` |
| `GET` | `/api/pharmacies/{pharmacy_id}/audit-history` | `pharmacy_owner` (own store) | Path: `pharmacy_id`; Query: `medicine_id?`, `update_source?`, `limit=50` | `200` `List[InventoryAuditLogSchema]`; `401`; `403` `"You are not authorized to inspect audit logs for another pharmacy"` | `routers/pharmacies.py` -> `get_inventory_audit_history` |
| `GET` | `/api/pharmacies/{pharmacy_id}/freshness` | Public | Path: `pharmacy_id`; Query: `verified_only?` | `200` `PharmacyFreshnessReportSchema`; `404` `"Pharmacy not found"` | `routers/pharmacies.py` -> `get_pharmacy_freshness` |
| `GET` | `/api/pharmacies/{pharmacy_id}` | Public | Path: `pharmacy_id`; Query: `lat?`, `lng?` | `200` `PharmacySchema`; `404` `"Pharmacy not found"` | `routers/pharmacies.py` -> `get_pharmacy_by_id` |
| `PUT` & `POST` | `/api/pharmacies/{pharmacy_id}/inventory/{medicine_id}` | `pharmacy_owner` (own store) | Path: `pharmacy_id`, `medicine_id`; Body: `StockUpdateSchema` | `200` `PharmacyStockSchema`; `401`; `403` wrong store/role; `404` pharmacy/medicine not found; `422` invalid qty/price | `routers/pharmacies.py` -> `update_pharmacy_stock` |
| `GET` | `/api/reservations` | Authenticated (scoped to user/store) | Query: `status?` | `200` `List[ReservationSchema]`; `401` | `routers/reservations.py` -> `get_reservations` |
| `POST` | `/api/reservations/verify-qr` | `pharmacy_owner` (own store) | Body: `QrVerificationRequest` (`codeOrQrPayload`, `completePickup`) | `200` `QrVerificationResponse`; `400` empty / QR token mismatch / cancelled dispense; `403` wrong store; `404` not found; `409` duplicate pickup blocked | `routers/reservations.py` -> `verify_reservation_qr` |
| `GET` | `/api/reservations/verify/{code}` | `pharmacy_owner` (own store) | Path: `code` | `200` `ReservationSchema`; `400` blank code; `403` role; `404` `"No reservation found matching code..."` | `routers/reservations.py` -> `verify_reservation_code` |
| `POST` | `/api/reservations` | Authenticated (owner restricted to own store) | Header: `Idempotency-Key?`; Body: `ReservationCreate` | `201` `ReservationSchema` (`200`/existing on idempotency race); `401`; `403`; `404`; `409` out of stock / insufficient stock / conflict; `422` qty `1..10` | `routers/reservations.py` -> `create_reservation` |
| `PATCH` | `/api/reservations/{reservation_id}/status` | Authenticated (owner own store / patient own hold cancel only) | Path: `reservation_id`; Body: `ReservationStatusUpdate` | `200` `ReservationSchema`; `400` invalid status transition; `401`; `403`; `404`; `409` concurrent modification | `routers/reservations.py` -> `update_reservation_status` |
| `DELETE` | `/api/reservations/{reservation_id}` | Authenticated (owner own store / patient own hold) | Path: `reservation_id` | `200` `{"message": ...}`; `400` `"Completed reservations cannot be deleted"`; `401`; `403`; `404`; `409` | `routers/reservations.py` -> `delete_reservation` |
| `GET` | `/api/notifications` | Authenticated (own rows) | None | `200` `List[NotificationSchema]`; `401` | `routers/notifications.py` -> `get_notifications` |
| `PATCH` | `/api/notifications/{notification_id}/read` | Authenticated (own row) | Path: `notification_id` | `200` `{"message": "Notification marked as read"}`; `401` | `routers/notifications.py` -> `mark_notification_read` |
| `PATCH` | `/api/notifications/mark-read` | Authenticated (own rows) | None | `200` `{"message": "Notifications marked as read"}`; `401` | `routers/notifications.py` -> `mark_all_read` |
| `GET` | `/api/analytics/summary` | `pharmacy_owner` (own store) | None | `200` `{pharmacyId, totalMedicines, totalPharmacies:1, activeReservations, completedReservations, lowStockCount, outOfStockCount}`; `401`; `403` | `routers/analytics.py` -> `get_analytics_summary` |
| `GET` | `/api/alerts/saved` | Authenticated | None | `200` `List[SavedMedicineSchema]`; `401` | `routers/alerts.py` -> `list_saved_medicines` |
| `PUT` | `/api/alerts/saved/{medicine_id}` | Authenticated | Path: `medicine_id`; Body: `SavedMedicineUpsertRequest` | `200` `SavedMedicineSchema`; `401`; `404` `"Medicine not found"` | `routers/alerts.py` -> `upsert_saved_medicine` |
| `DELETE` | `/api/alerts/saved/{medicine_id}` | Authenticated | Path: `medicine_id` | `200` `{"message": "Saved medicine removed", "medicineId": ...}`; `401` | `routers/alerts.py` -> `delete_saved_medicine` |
| `GET` | `/api/alerts/preferences` | Authenticated | None | `200` `AlertPreferenceSchema` (auto-creates defaults); `401` | `routers/alerts.py` -> `get_alert_preferences` |
| `PUT` | `/api/alerts/preferences` | Authenticated | Body: `AlertPreferenceUpdateRequest` | `200` `AlertPreferenceSchema`; `401` | `routers/alerts.py` -> `update_alert_preferences` |

---

### 8. Frontend Pages, Routes & State Management

#### Frontend Routes ([src/App.tsx](file:///c:/Users/ASUS/Desktop/MedStash/src/App.tsx))
| Route Path | Component & File Path | Access (Public / Protected / Role) | Purpose, UI Sections & Modals |
| :--- | :--- | :--- | :--- |
| `/` | `Home` (`src/pages/Home.tsx`) | Public | Hero section with `SearchBox`, GPS detector & lazy WebGL `Hero3DShowcase`, 9 category cards, 4 popular medicines (`PerspectiveCard`), platform workflow/safety cards |
| `/search` | `SearchPage` (`src/pages/SearchPage.tsx`) | Public | Search bar, location/area search, category chips, Rx/OTC & stock filters, `Smart Pharmacy Comparison` backend integration (`smart`, `price`, `distance`, `freshness`, `availability`), medicine & store cards |
| `/medicine/:id` | `MedicineDetails` (`src/pages/MedicineDetails.tsx`) | Public | Breadcrumbs, medicine metadata/save button, generic molecule banner, **Verified Store Stock** vs. **Unverified, Demo & Directory Pharmacies**, Clinical Reference sidebar |
| `/map` | `MapPage` (`src/pages/MapPage.tsx`) | Public | Interactive Leaflet OpenStreetMap tile view, live GPS & area search, radius (`5 km` etc.), `all`/`open24`/`verified` filters, selected medicine stock & reserve CTA |
| `/dashboard` | `Dashboard` (`src/pages/Dashboard.tsx`) | Protected (`role: ["patient"]`) | Patient KPI cards (`Active Holds`, Saved Medications, Listed Pharmacies), `My Reservations` + `Cancelled Holds`, Digital Pickup Pass QR dialog, `Saved Medicines`, `Availability Alerts` preferences & notifications |
| `/pharmacy-dashboard` | `PharmacyOwnerDashboard` (`src/pages/PharmacyOwnerDashboard.tsx`) | Protected (`role: ["pharmacy_owner"]`) | Store KPI summary, `Stock Management` (table/cards, Add/Create medicine modal, blur/Enter price save), `Patient Pickups` (QR camera/manual scanner + status buttons), `Record Walk-in Sale`, `Audit History` |
| `/owner` | `Navigate` redirect | Protected / Redirect | Redirects cleanly to `/pharmacy-dashboard` (`replace`) |
| `/login` | `LoginPage` (`src/pages/LoginPage.tsx`) | Public | Sign In / Create Account tabs, Patient vs. Pharmacy Owner registration + GPS store locator, conditional academic Demo Login panel (hidden when backend disables `demoLoginEnabled`) |
| `*` | `Home` (`src/pages/Home.tsx`) | Public Fallback | Catch-all fallback rendering Homepage |

- **API Client ([src/services/api.ts](file:///c:/Users/ASUS/Desktop/MedStash/src/services/api.ts)):**
  - **Base URL Resolution:** `VITE_API_URL ? `${VITE_API_URL}/api` : "/api"` (`vite.config.ts` proxies `/api` to `http://127.0.0.1:8000` in dev; Vercel routes `/api/*` via [vercel.json](file:///c:/Users/ASUS/Desktop/MedStash/vercel.json) on the same HTTPS origin in production).
  - **Auth & Error Handling:** Sends `credentials: "include"` on every `fetch` (with optional `inMemoryAuthToken` memory-only slot — **never** persisted to storage), `15000 ms` `AbortController` timeout (`408 TIMEOUT`), HTML-response `502 BAD_GATEWAY` guard, structured `ApiError` status mapping (`0/401/403/404/408/409/422/500`), FastAPI validation message formatting, and dispatches `window` custom event `"medstash-session-expired"` on authenticated `401` responses.
- **State Management & Storage Keys ([src/context/AppContext.tsx](file:///c:/Users/ASUS/Desktop/MedStash/src/context/AppContext.tsx)):**
  - Uses React Context (`AppProvider` / `useApp`) with `AbortController` + request sequence counters to prevent stale async overwrites.
  - **`localStorage` keys (names only, zero auth secrets/passwords):** `medstash_user_coords`, `medstash_location_name`, `medstash_saved_medicines`, `medstash_theme`.
  - **`sessionStorage`:** Not used (`Not found / Not implemented`).
- **UI/UX Styling Setup:**
  - `tailwind.config.js`: Custom medical navy (`navy.950..50`), clinical blue (`clinical.900..50`), surfaces (`#F4F7FA`, `#FFFFFF`), shadows (`card`, `card-hover`, `elevated`), `"Plus Jakarta Sans"` display/sans fonts (`index.html`).
  - `src/index.css`: CSS custom properties (`--ms-navy-900`, `--ms-blue-700`, `--ms-teal-600`, `--ms-canvas`), accessible `.visually-hidden`, native `dialog:modal` top-layer backdrop blur styling, `.btn-*` and `.med-card*` classes.
  - Icons: `lucide-react`; animations & 3D: `three` (`Hero3DScene.tsx`) + `motion/react` (`MotionConfig reducedMotion="user"`).

---

### 9. Implementation & Security Details

- **Backend Entry & Execution Flow ([backend/app/main.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/main.py) & [api/index.py](file:///c:/Users/ASUS/Desktop/MedStash/api/index.py)):**
  - Lifespan (and Vercel cold-start import hook) executes `Base.metadata.create_all`, `ensure_schema_updates()`, and `seed_database`.
  - Middleware: `CORSMiddleware` (`allow_origins=CORS_ORIGINS`, `allow_credentials=True`, `allow_methods=["*"]`, `allow_headers=["*"]`, `expose_headers=["X-Request-Id"]`) + global `@app.exception_handler(Exception)` returning structured `500` JSON without stack trace leaks.
  - Modular layout: `routers/` (HTTP transport & RBAC) -> `services/freshness.py` (domain freshness & audit logging) -> `models.py` / `schemas.py` / `security.py` / `database.py` / `config.py`.
- **Authentication & Hashing ([backend/app/security.py](file:///c:/Users/ASUS/Desktop/MedStash/backend/app/security.py)):**
  - Passwords hashed with `bcrypt.hashpw(..., bcrypt.gensalt())` (default `bcrypt` cost factor `12` rounds) and checked via `bcrypt.checkpw`.
  - Tokens signed via `PyJWT` using `HS256`, default expiry `60` minutes (`ACCESS_TOKEN_EXPIRE_MINUTES`).
  - Claims: `sub` (user ID), `role`, `email`, `jti` (`uuid4().hex`), `iat`, `exp`.
  - Token transport: `HttpOnly` cookie `medstash_access_token` (or `Authorization: Bearer <token>` header fallback). Logout persists `jti` in `revoked_tokens` and opportunistically prunes expired revocations.
- **RBAC, CORS, Validation & Security Posture:**
  - RBAC: `get_current_user` (any active authenticated user) and `require_pharmacy_owner` (must have `role == "pharmacy_owner"` and valid `Pharmacy` record), plus per-endpoint tenant ownership checks (`current_user.pharmacy_id != pharmacy_id` -> `403`).
  - Validation rules (`schemas.py`, `auth.py`): Email regex `^[^@\s]+@[^@\s]+\.[^@\s]+$`, password min `8` chars (`max=128`) requiring at least 1 letter and 1 digit, reservation quantity `1..10`, stock quantity `0..100000`, stock price `> 0..1000000`, lat `-90..90`, lng `-180..180`. Note: Frontend Rx upload (`ReservationModal.tsx`) reads file locally via `FileReader.readAsDataURL` for preview only (`Not uploaded to backend`; no server file-upload size filter implemented).
  - Rate limiting / Security headers middleware: FastAPI rate limiting (`slowapi`, etc.) is **Not implemented** on backend routes; HTTP security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`) are enforced at edge in `vercel.json`.
  - Seed & Demo Toggles: `SEED_DEMO_DATA` defaults to `false` when `ENVIRONMENT=production`; `ENABLE_DEMO_LOGIN` is strictly `False` whenever `ENVIRONMENT=production` regardless of env overrides. Startup raises `RuntimeError` in production if `SECRET_KEY` is missing or matches the placeholder string. Legacy unreferenced `src/data/mockData.ts` exists statically in repo but is never imported by runtime code (`api.ts` throws explicit `ApiError` rather than falling back to mock arrays).

---

### 10. Validation Rules, Existing Tests & Real Defect History

- **Test Files & Scripts:**
  - Backend automated suite: `backend/tests/test_api.py` (**18 tests**, executed via `backend\.venv\Scripts\python.exe -m pytest backend/tests/test_api.py -v`):
    1. `test_successful_login_cookie_and_invalid_password`
    2. `test_expired_invalid_and_revoked_tokens`
    3. `test_patient_vs_pharmacy_owner_access_and_isolation`
    4. `test_demo_login_disabled_in_production`
    5. `test_nearby_pharmacies_is_read_only_and_osm_accuracy`
    6. `test_reservation_transactional_integrity_idempotency_and_concurrency`
    7. `test_api_health_and_error_contracts`
    8. `test_unhandled_500_returns_structured_json`
    9. `test_stock_freshness_system`
    10. `test_reservation_qr_verification`
    11. `test_smart_pharmacy_comparison`
    12. `test_inventory_audit_history`
    13. `test_medicine_availability_alerts`
    14. `test_security_price_manipulation_and_invalid_quantities_rejected`
    15. `test_security_unauthorized_cross_role_and_cross_pharmacy_matrix`
    16. `test_security_invalid_status_transitions_and_legacy_qr_backfill`
    17. `test_sqlite_to_postgres_migration_utility_preserves_all_data`
    18. `test_vercel_serverless_entrypoint_boots_cleanly`
  - Frontend build / typecheck scripts (`package.json`): `"build": "tsc --noEmit && tsc -p tsconfig.node.json --noEmit && vite build"`. ESLint / Prettier / frontend unit test runner: **Not found / Not implemented**.
- **Exact Boundary Validations & Real Error Messages (for Test Cases):**
  - Weak password (`<8` chars or missing letter/number): `422` -> `"Password must be at least 8 characters and include both letters and numbers"`
  - Invalid email format: `422` -> `"Invalid email address format"`
  - Duplicate email registration: `409` -> `"An account with this email already exists"`
  - Owner missing pharmacy metadata/coords: `422` -> `"Pharmacy name, address, and area are required for pharmacy owner registration"` / `"Valid latitude and longitude coordinates are required for pharmacy registration"`
  - Bad credentials: `401` -> `"Invalid email or password"`
  - Demo login in production: `403` -> `"Demo login is disabled in production"`
  - Missing/expired/revoked JWT: `401` -> `"Authentication required"` / `"Session expired, please sign in again"` / `"Session has been signed out"`
  - Wrong role / wrong pharmacy: `403` -> `"Pharmacy owner access required"` / `"You are not authorized to modify inventory for another pharmacy"` / `"This pickup pass belongs to a different pharmacy store"`
  - Invalid reservation qty (`0`, `-2`, `11`): `422` (Pydantic `ge=1, le=10`)
  - Insufficient / out-of-stock / unstocked reservation: `404` `"{medicine.name} is not stocked at {pharmacy.name}"` or `409` `"{medicine.name} is currently out of stock at {pharmacy.name}"` / `"Insufficient stock for {medicine.name}: only {n} unit(s) available"`
  - Invalid status transition (e.g. `Picked Up -> Cancelled`): `400` `"Cannot transition reservation from 'Picked Up' to 'Cancelled'"`
  - Duplicate QR pickup dispense: `409` `"Duplicate pickup blocked: reservation {code} was already verified and dispensed (...)."`
- **Real Defect History Observed (`git log` & Source Fixes):**
  1. **Vercel `/api` 404 in Production (Commit `1869273`):** Live site displayed `API Disconnected: The requested resource was not found` because `vercel.json` only served the SPA without a Python function. *Fix:* Added `api/index.py`, root `requirements.txt`, `.vercelignore`, `/api/(.*)` rewrites in `vercel.json`, and writable `/tmp/medstash.db` serverless fallback in `config.py`.
  2. **Legacy Demo Patient `404` & `qr_token` Backfill (`seed.py`, `auth.py`, `database.py` — Commit `06b9487`):** Upgraded local DBs still carried `user-patient-1` with old email `sarah.connor@example.com` causing `404` on `/demo-login`, and pre-migration reservation rows had `qr_token = NULL`. *Fix:* Normalized `INITIAL_USERS` by `id` during seeding, matched `id | email` in `/demo-login`, and backfilled `qr_token = 'MSQR-' || UPPER(SUBSTR(id, -8))` in `ensure_schema_updates()`.
  3. **Audit History Identity-Map Stale Stock Quantity (`reservations.py` `_restore_stock_once` — Commit `06b9487`):** Bulk SQL `UPDATE ... + quantity` left SQLAlchemy's cached `PharmacyStock` ORM instance holding the pre-restore `quantity` unless expired, skewing audit log `new_quantity`. *Fix:* Added `db.expire(stock_before)` before querying refreshed `stock`.
  4. **Un-debounced Counter Price Input & Responsive Layout Defects (`PharmacyOwnerDashboard.tsx`, `PharmacyCard.tsx`, `App.tsx` — Commit `06b9487`):** Typing multi-digit prices fired `PUT` calls on every keystroke, `/owner` fell through to `<Home />`, and missing `distanceText` appended `" away"` to neighborhood names (`"HAL 2nd Stage away"`). *Fix:* Buffered price drafts (`onBlur`/`Enter`), added `/owner` redirect, and fixed `formattedDistance` logic.

---

### 11. Deployment & Environment Configuration

- **Configuration Files:**
  - `vercel.json`: Functions `api/index.py` (`includeFiles: "backend/app/**"`), rewrites `/api` & `/api/(.*)` -> `/api/index.py`, SPA fallback `/((?!api/).*)` -> `/index.html`, headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
  - `render.yaml`: Render Blueprint defining Python web service `medstash-api` (`rootDir: backend`, `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, `healthCheckPath: /api/health`) and free managed PostgreSQL `medstash-db`.
  - `vite.config.ts`: Host `0.0.0.0`, port `5173`, dev proxy `/api` -> `http://127.0.0.1:8000` (`changeOrigin: true`).
  - `tsconfig.json` / `tsconfig.node.json`: Strict TS (`ES2020`, `Bundler` module resolution, `react-jsx`, `noEmit: true`).
- **Environment Variable Names Only:**
  - **Frontend:**
    - `VITE_API_URL` — Optional external FastAPI origin URL for builds where frontend and backend are hosted on separate domains (leave unset for local Vite proxy or same-origin Vercel `/api`).
  - **Backend:**
    - `ENVIRONMENT` — `development` or `production` (strictly enforces `SECRET_KEY` and disables demo login when `production`).
    - `SECRET_KEY` — Secret signing key for `HS256` JWT tokens.
    - `ACCESS_TOKEN_EXPIRE_MINUTES` — JWT & cookie lifetime in minutes (default `60`).
    - `AUTH_COOKIE_NAME` — Override name for HttpOnly session cookie (default `medstash_access_token`).
    - `COOKIE_SECURE` — `true`/`false` HTTPS-only cookie flag.
    - `COOKIE_SAMESITE` — `lax`, `strict`, or `none`.
    - `CORS_ORIGINS` — Comma-separated allowed browser origins (auto-appends `VERCEL_URL` / `VERCEL_BRANCH_URL` / `VERCEL_PROJECT_PRODUCTION_URL` when running on Vercel).
    - `DATABASE_URL` — SQLAlchemy DB URL (normalizes `postgres://` and `postgresql://` to `postgresql+psycopg://`); falls back to local/tmp SQLite if unset.
    - `MEDSTASH_DB_PATH` — Optional explicit filesystem path for SQLite database.
    - `SEED_DEMO_DATA` — Controls whether demo pharmacies/users are seeded (`false` by default in production).
    - `ENABLE_DEMO_LOGIN` — Enables `/api/auth/demo-login` (`false` unconditionally when `ENVIRONMENT=production`).
    - Platform-injected runtime vars checked: `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `PORT` (Render), `SOURCE_DATABASE_URL` (migration script).

---

### 12. Recommended 6 Screenshots for Chapter 8

1. **Landing Page & 3D Hero (`/`)** — Proves interactive WebGL 3D Pharmacy Network Core (or fallback), live backend `Online` telemetry, medicine search bar, GPS detection, and healthcare typography/UI hierarchy.
2. **Authentication & Role Registration (`/login`)** — Proves genuine credential login/registration UI, Patient vs. Pharmacy Owner role toggle with pharmacy coordinates registration, password rules, and clearly separated academic demo login panel.
3. **Medicine Search & Smart Pharmacy Comparison (`/search?q=Dolo`)** — Proves multi-filter search alongside live backend Smart Comparison sorting (`Smart`, `Lowest Price`, `Nearest`, `Freshest Stock`), freshness tiers, and Demo vs. Verified badges.
4. **Medicine Details & Clinical Transparency (`/medicine/dolo-650`)** — Proves separation of **Verified Store Stock** vs. **Unverified, Demo & Directory Pharmacies**, generic molecule info, Clinical Reference sidebar, and **Reservation Modal** with generated `RES-...` pass & QR code.
5. **Patient Dashboard & Availability Alerts (`/dashboard`)** — Proves role-protected patient portal displaying active/cancelled holds, Digital Pickup Pass QR modal, Saved Medicines watchlist, and custom Availability Alert preferences & notifications.
6. **Pharmacy Owner Dashboard — Inventory, QR Verification & Audit History (`/pharmacy-dashboard`)** — Proves multi-tenant owner RBAC portal, live inventory stock/price updates, QR pickup pass verification with duplicate-pickup blocking, and chronological `InventoryAuditLog` history (plus mobile viewport `390×844` responsiveness).
