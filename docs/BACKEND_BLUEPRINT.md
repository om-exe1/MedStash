# MedStash — Backend Architecture Blueprint (Phase 0 Audit)

> **Audit Scope:** Read-only inspection of the entire MedStash repository (React/TypeScript/Vite frontend + FastAPI/SQLAlchemy backend + Vercel/Render deployment manifests). No application code was edited.
>
> **Important Stack Note:** The prompt references Mongoose/Node/CJS/ESM conventions, but this repository's actual backend is **Python 3 / FastAPI / SQLAlchemy 2.0** (`backend/app/*`), deployed as a **Vercel Python Serverless Function** (`api/index.py`) and configured for **Render** (`render.yaml`) with **SQLite** (local/ephemeral Vercel `/tmp`) or **PostgreSQL (`psycopg` v3)** in production. There is **no** Node.js, Express, or Mongoose code in this repository.

---

## 1. Repository Structure & Configuration Inventory

### 1.1 Directory Tree (source, config & deployment files)

```text
MedStash/
├── .env.example                          # Frontend env template (VITE_API_URL)
├── .vercelignore
├── DEPLOYMENT.md
├── README.md
├── index.html                            # SPA shell (data-theme="light", theme-color #F4F7FA)
├── package.json                          # Frontend (type: "module", React 18, Vite 6, TS 5.6)
├── postcss.config.js
├── push_to_github.bat
├── render.yaml                           # Render web service (medstash-api) + free Postgres (medstash-db)
├── requirements.txt                      # Root Python deps (for Vercel serverless)
├── start_all.bat / start_backend.bat
├── tailwind.config.js                    # Tailwind v3.4.16 + Clinical Daylight token bridge
├── tsconfig.json / tsconfig.node.json
├── vercel.json                           # /api -> api/index.py, SPA fallback -> /index.html, security headers
├── vite.config.ts                        # Dev proxy /api -> http://127.0.0.1:8000, vendor chunks
├── api/
│   └── index.py                          # Vercel serverless FastAPI wrapper (adds backend/ to sys.path)
├── backend/
│   ├── .env.example                      # Backend env template
│   ├── README.md
│   ├── requirements.txt                  # FastAPI, Uvicorn, SQLAlchemy, psycopg, PyJWT, bcrypt, httpx, pytest
│   ├── run.py                            # Local Uvicorn dev runner (127.0.0.1:8000, reload=True)
│   ├── medstash.db (+ -shm / -wal)       # Local SQLite database (WAL mode)
│   ├── expand_medicines.py               # Standalone catalog expansion script
│   ├── seed_massive_medicines.py         # Standalone massive catalog seed script
│   ├── generate_guide_pdf.py             # Docs generator
│   ├── scripts/
│   │   └── migrate_sqlite_to_postgres.py # SQLite -> Postgres migration utility
│   ├── tests/
│   │   └── test_api.py                   # 18 pytest API integration tests
│   └── app/
│       ├── main.py                       # FastAPI app, CORS, global 500 handler, routers, /api/health
│       ├── config.py                     # Env loading, JWT/cookie settings, CORS, demo flags, DB URL normalization
│       ├── database.py                   # SQLAlchemy engine, SessionLocal, get_db, SQLite schema auto-patcher
│       ├── models.py                     # 10 ORM models (SQLAlchemy declarative_base)
│       ├── schemas.py                    # Pydantic v2 CamelModel request/response schemas
│       ├── security.py                   # bcrypt hashing, HS256 JWT + jti revocation, RBAC dependencies
│       ├── seed.py                       # Baseline medicines (8) + Demo Pharmacies A–E + 2 demo users
│       ├── services/
│       │   ├── __init__.py
│       │   └── freshness.py              # Stock freshness tier/age calculator + immutable audit logger
│       └── routers/
│           ├── auth.py                   # /api/auth
│           ├── medicines.py              # /api/medicines
│           ├── pharmacies.py             # /api/pharmacies
│           ├── reservations.py           # /api/reservations
│           ├── alerts.py                 # /api/alerts
│           ├── notifications.py          # /api/notifications
│           └── analytics.py              # /api/analytics
├── docs/                                 # Project synopsis/PPT documents (no BACKEND_BLUEPRINT.md before Phase 0)
└── src/
    ├── main.tsx / App.tsx / index.css / vite-env.d.ts
    ├── context/AppContext.tsx            # Global state, auth bootstrap, API sync, geolocation, saved meds, toasts
    ├── services/api.ts                   # Fetch wrapper (credentials: include, timeout, AbortSignal, ApiError)
    ├── types/domain.ts                   # TypeScript interfaces mirroring backend Pydantic schemas
    ├── utils/holdTime.ts                 # UTC ISO hold countdown parser
    ├── data/mockData.ts                  # Unused legacy 2,775-line mock dataset (not imported by AppContext)
    ├── components/
    │   ├── Navbar.tsx, SearchBox.tsx, PharmacyCard.tsx, MedicineFlipCard.tsx
    │   ├── ReservationModal.tsx, ToastContainer.tsx
    │   ├── hero/ (Hero3DScene.tsx, Hero3DShowcase.tsx, HeroFallbackIllustration.tsx)
    │   └── ui/ (Badge.tsx, CounterHoldPass.tsx, DialogModal.tsx, MagneticButton.tsx,
    │            PageTransition.tsx, PerspectiveCard.tsx, ReservationQrCode.tsx,
    │            SpatialCard.tsx, StateViews.tsx, index.ts)
    └── pages/
        ├── Home.tsx, LoginPage.tsx, SearchPage.tsx, MedicineDetails.tsx
        ├── MapPage.tsx, Dashboard.tsx, PharmacyOwnerDashboard.tsx
```

### 1.2 Runtime & Package Summary

| Layer | Path | Module System | Key Dependencies |
|---|---|---|---|
| **Frontend** | `package.json` | **ESM (`"type": "module"`) + TypeScript 5.6 (`strict: true`)** | `react ^18.3.1`, `react-router-dom ^6.28.0`, `motion ^11.15.0`, `leaflet ^1.9.4`, `qrcode ^1.5.4`, `three ^0.187.0`, `@react-three/fiber ^8.18.0`, `lucide-react ^0.468.0`, `tailwindcss ^3.4.16`, `vite ^6.0.5` |
| **Backend** | `backend/app/` | **Python package (`app.*`), FastAPI + SQLAlchemy 2.0** | `fastapi>=0.115.0`, `uvicorn[standard]>=0.30.0`, `sqlalchemy>=2.0.30`, `psycopg[binary]>=3.2.0`, `pydantic>=2.7.0`, `httpx>=0.28.0`, `PyJWT>=2.9.0`, `bcrypt>=4.2.0`, `python-dotenv>=1.0.0`, `pytest>=8.0.0` |
| **Serverless Entry** | `api/index.py` | Python (Vercel Function) | Wraps `backend/app.main:app`, runs `initialize_database()` on cold start |

### 1.3 Deployment & Config Files

- **`vite.config.ts`:** Proxies `/api` to `http://127.0.0.1:8000` during local `npm run dev`. Splits vendor chunks (`react-vendor`, `motion-vendor`, `leaflet-vendor`, `icons-vendor`).
- **`vercel.json`:**
  - `functions["api/index.py"].includeFiles = "backend/app/**"`
  - Rewrites `/api` and `/api/(.*)` → `/api/index.py`; all other paths → `/index.html`.
  - Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), geolocation=(self)`.
- **`render.yaml`:** Web service `medstash-api` (`rootDir: backend`, `startCommand: uvicorn app.main:app --host 0.0.0.0 --port $PORT`, `healthCheckPath: /api/health`) + free Postgres DB `medstash-db`. Sets `ENVIRONMENT=production`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, `SEED_DEMO_DATA=false`, `ENABLE_DEMO_LOGIN=false`, `SECRET_KEY` (`generateValue: true`), `CORS_ORIGINS` (`sync: false`).
- **`.env.example` (frontend):** `VITE_API_URL=` (empty uses relative `/api`).
- **`backend/.env.example`:** `ENVIRONMENT`, `SECRET_KEY`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `COOKIE_SECURE`, `COOKIE_SAMESITE`, `CORS_ORIGINS`, `DATABASE_URL` (optional), `SEED_DEMO_DATA`, `ENABLE_DEMO_LOGIN`.

---

## 2. Complete Frontend ↔ Backend Endpoint Contract Audit

Base URL resolved in `src/services/api.ts`:
- `const API_BASE = rawApiUrl ? `${rawApiUrl}/api` : "/api";`
- Global fetch behavior: `credentials: "include"`, `Accept: application/json`, `X-Requested-With: XMLHttpRequest`, optional in-memory `Authorization: Bearer ...` (never persisted to storage), `15000ms` timeout, HTML-response `502` guard, global `medstash-session-expired` event on `401` (except `/auth/*` login/register/demo-login/me).

### 2.1 Existing Backend Endpoints & Frontend Usage Matrix

| Prefix | Method & Path | Auth / RBAC | Query / Request Body | Response Schema (current) | Frontend Callers |
|---|---|---|---|---|---|
| **Health** | `GET /api/health` (also `/`, `/api`, `/api/`) | Public | — | `{ status, service, version, demoMode, demoLoginEnabled, storageBackend, docs }` | `AppContext` bootstrap & `refreshData()` |
| **Auth** | `POST /api/auth/register` | Public | `{ role, name, email, password, pharmacyName?, pharmacyAddress?, pharmacyArea?, pharmacyPhone?, lat?, lng? }` | `201` `{ tokenType: "cookie", expiresIn, user: UserProfile }` + sets HttpOnly cookie | `LoginPage.tsx` |
| **Auth** | `POST /api/auth/login` | Public | `{ email, password }` | `{ tokenType: "cookie", expiresIn, user: UserProfile }` + sets HttpOnly cookie | `LoginPage.tsx` |
| **Auth** | `POST /api/auth/demo-login` | Public (403 in prod) | `{ role: "patient" \| "pharmacy_owner" }` | `{ tokenType: "cookie", expiresIn, user: UserProfile }` + sets HttpOnly cookie | `LoginPage.tsx` (when `demoLoginEnabled`) |
| **Auth** | `GET /api/auth/me` | `get_current_user` | — | `UserProfileSchema` (`id, role, name, email, pharmacyId?, pharmacyName?`) | `AppContext` bootstrap |
| **Auth** | `POST /api/auth/logout` | Public (revokes if present) | — | `{ message: "Signed out" }` + clears cookie | `Navbar.tsx` via `AppContext.logout()` |
| **Medicines** | `GET /api/medicines` | Public | `?q=&category=&popular=` | `MedicineSchema[]` | `AppContext` bootstrap / refresh (`Home`, `SearchPage`, `MapPage`, `MedicineDetails`, `Dashboard`, `PharmacyOwnerDashboard`) |
| **Medicines** | `GET /api/medicines/{medicine_id}` | Public | — | `MedicineSchema` | `api.getMedicineById` (defined, not directly called by pages) |
| **Medicines** | `POST /api/medicines` | `require_pharmacy_owner` | `MedicineCreate` | `201` `MedicineSchema` | `PharmacyOwnerDashboard` → Add Medicine drawer (`+ Create New`) |
| **Pharmacies** | `GET /api/pharmacies` | Public | `?lat=&lng=&include_demo=` | `PharmacySchema[]` (eager `stock_items`) | `AppContext` bootstrap / refresh |
| **Pharmacies** | `GET /api/pharmacies/nearby` | Public | `?lat=&lng=&radius=5&include_osm=true&include_demo=` | `PharmacySchema[]` (DB + live Overpass/Nominatim OSM fallback) | `MapPage.tsx` |
| **Pharmacies** | `GET /api/pharmacies/compare` | Public | `?medicine_id=&lat=&lng=&max_distance=&sort_by=smart&in_stock_only=&verified_only=&include_demo=` | `PharmacyComparisonResponseSchema` | `SearchPage.tsx` (`Compare Stores` view) |
| **Pharmacies** | `GET /api/pharmacies/search-area` | Public | `?q=&radius=10&include_osm=true&include_demo=` | `PharmacySchema[]` | Defined in `api.ts`; **unused** (see Gap #1 below!) |
| **Pharmacies** | `GET /api/pharmacies/{pharmacy_id}` | Public | `?lat=&lng=` | `PharmacySchema` | `AppContext.syncPharmacyFromBackend()` |
| **Pharmacies** | `GET /api/pharmacies/{pharmacy_id}/freshness` | Public | `?verified_only=` | `PharmacyFreshnessReportSchema` | Defined in `api.ts`; **unused** in UI |
| **Pharmacies** | `GET /api/pharmacies/{pharmacy_id}/audit-history` | `require_pharmacy_owner` + ownership check | `?medicine_id=&update_source=&limit=50` | `InventoryAuditLogSchema[]` | `PharmacyOwnerDashboard` → `Audit History` tab |
| **Pharmacies** | `PUT` / `POST /api/pharmacies/{pharmacy_id}/inventory/{medicine_id}` | `require_pharmacy_owner` + ownership check | `{ status?, quantity?, price?, lastUpdated?, note? }` | `PharmacyStockSchema` (also writes `InventoryAuditLog` + dispatches alerts) | `PharmacyOwnerDashboard` → `Stock Management` & Add Medicine drawer |
| **Reservations** | `GET /api/reservations` | `get_current_user` (role-scoped) | `?status=` | `ReservationSchema[]` | `AppContext.loadAuthenticatedData()` (`Dashboard`, `PharmacyOwnerDashboard`, `Navbar` badge) |
| **Reservations** | `POST /api/reservations` | `get_current_user` (owner scoped to own store) | `{ medicineId, pharmacyId, quantity, patientName, patientPhone?, timeSlot?, idempotencyKey? }` + optional `Idempotency-Key` header | `201` `ReservationSchema` (atomic conditional stock decrement) | `ReservationModal.tsx` (`CounterHoldPass` result) & `PharmacyOwnerDashboard` (`Record Walk-in Sale`) |
| **Reservations** | `PATCH /api/reservations/{reservation_id}/status` | `get_current_user` (patient cancel-only; owner own-store) | `{ status }` | `ReservationSchema` (atomic state guard + single stock restore on cancel) | `Dashboard` (cancel), `CounterHoldPass` (cancel), `PharmacyOwnerDashboard` (dispense / cancel / walk-in complete) |
| **Reservations** | `GET /api/reservations/verify/{code}` | `require_pharmacy_owner` + own store | — | `ReservationSchema` | Defined in `api.ts`; superseded by `verify-qr` |
| **Reservations** | `POST /api/reservations/verify-qr` | `require_pharmacy_owner` + own store | `{ codeOrQrPayload, completePickup }` | `QrVerificationResponse` (`valid, alreadyVerified, canDispense, message, reservation`) | `PharmacyOwnerDashboard` → `Patient Pickups` QR/code verifier |
| **Reservations** | `DELETE /api/reservations/{reservation_id}` | `get_current_user` (owner/patient scoped) | — | `{ message }` (restores stock if active) | Backend only (no UI button) |
| **Alerts** | `GET /api/alerts/saved` | `get_current_user` | — | `SavedMedicineSchema[]` | `AppContext.loadAuthenticatedData()` |
| **Alerts** | `PUT /api/alerts/saved/{medicine_id}` | `get_current_user` | `{ alertEnabled }` | `SavedMedicineSchema` | `AppContext.toggleSaveMedicine` / `toggleMedicineAlert` |
| **Alerts** | `DELETE /api/alerts/saved/{medicine_id}` | `get_current_user` | — | `{ message, medicineId }` | `AppContext.toggleSaveMedicine` |
| **Alerts** | `GET /api/alerts/preferences` | `get_current_user` | — | `AlertPreferenceSchema` | `AppContext.loadAuthenticatedData()` |
| **Alerts** | `PUT /api/alerts/preferences` | `get_current_user` | `AlertPreferenceUpdateRequest` | `AlertPreferenceSchema` | `Dashboard` → `Availability Alerts` tab |
| **Notifications** | `GET /api/notifications` | `get_current_user` | — | `NotificationSchema[]` | `AppContext.loadAuthenticatedData()` |
| **Notifications** | `PATCH /api/notifications/{id}/read` | `get_current_user` | — | `{ message }` | `Dashboard` → `Availability Alerts` tab |
| **Notifications** | `PATCH /api/notifications/mark-read` | `get_current_user` | — | `{ message }` | `Dashboard` → `Availability Alerts` tab |
| **Analytics** | `GET /api/analytics/summary` | `require_pharmacy_owner` | — | `{ pharmacyId, totalMedicines, totalPharmacies, activeReservations, completedReservations, lowStockCount, outOfStockCount }` | Defined in `api.ts`; **unused** in UI (KPIs are computed client-side!) |

### 2.2 Direct Browser Third-Party Calls (Bypassing Backend!)

| File & Line | External URL | Purpose |
|---|---|---|
| `src/context/AppContext.tsx:499` | `https://nominatim.openstreetmap.org/reverse?...` | Reverse-geocoding GPS coordinates to locality label |
| `src/pages/MapPage.tsx:302` | `https://nominatim.openstreetmap.org/search?...` | Area/locality search on Map page |
| `src/pages/SearchPage.tsx:339` | `https://nominatim.openstreetmap.org/search?...` | Area/locality search on Search page |
| `src/pages/MapPage.tsx:175` | `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` | Leaflet raster map tiles |
| `PharmacyCard.tsx`, `ReservationModal.tsx`, `CounterHoldPass.tsx`, `MapPage.tsx` | `https://www.google.com/maps/dir/?api=1&destination=...` | Outbound directions link (user navigation) |

---

## 3. Where Live API Data & Demo Seed Data Currently Mix

1. **Both `Live API` and `Demo` badges appear simultaneously in `Navbar.tsx`:**
   - `/api/health` returns `demoMode: SEED_DEMO_DATA` (defaults to `true` when `ENVIRONMENT != "production"`, including Vercel deployments unless `ENVIRONMENT=production` & `SEED_DEMO_DATA=false` are explicitly set).
   - So the backend is **live** (`backendConnected=true`) while **also** serving 5 seeded Indiranagar demo pharmacies (`xyz-pharmacy` / Demo Pharmacy A through E, `data_source="demo_seed"`, `is_demo=True`).
2. **Demo pharmacies leaking into non-Indiranagar user views:**
   - `GET /api/pharmacies` (`AppContext` bootstrap) does **NOT** pass `include_demo=false` and has **no radius filter** — it loads all 5 Bengaluru Indiranagar demo stores even when the user's GPS is in Uttar Pradesh / Delhi / elsewhere (producing distances like `1754.12 km` visible on `SearchPage`!).
   - `GET /api/pharmacies/nearby` filters by `radius` (so Demo Pharmacy A–E correctly vanish outside Indiranagar), **but** `MapPage.tsx:119-126` initializes `nearbyPharmacies` from `defaultPharmacies` (the unfiltered `GET /api/pharmacies` result) until GPS/location fetch completes.
   - `SearchPage.tsx` & `MedicineDetails.tsx` display demo stores alongside verified stores (clearly badged `Demo Store` / `Demo Snapshot`, and excluded only when `Verified Stock Only` is toggled).
3. **`src/pages/PharmacyOwnerDashboard.tsx` "Public Store Listing" link:**
   - Line `616` links to `/search?q=${encodeURIComponent(pharmacy.name)}`. Because `/search` filters **medicines** (`Medicine.name/generic/category/description/uses`), searching a pharmacy name like `"Demo Pharmacy A (Sample Store — Indiranagar)"` returns **0 medicines**!
4. **Unused large static mock file:**
   - `src/data/mockData.ts` (2,775 lines) is still in the repo even though `AppContext` no longer falls back to it.

---

## 4. Existing Database Models, Auth/RBAC, Error Handling & CORS

### 4.1 SQLAlchemy ORM Models (`backend/app/models.py`)

| Model / Table | Key Columns & Constraints |
|---|---|
| `Medicine` (`medicines`) | `id` (PK slug), `name`, `generic`, `form`, `strength`, `category`, `prescription_required`, `base_price`, `description`, `uses` (JSON), `dosage`, `side_effects` (JSON), `storage`, `popular` |
| `Pharmacy` (`pharmacies`) | `id` (PK), `name`, `address`, `area`, `distance`, `distance_text`, `rating`, `reviews_count`, `rating_source`, `verified`, `verification_status`, `open_status`, `phone`, `coord_x`, `coord_y`, `lat`, `lng`, `data_source`, `is_demo`, `last_updated_at` |
| `PharmacyStock` (`pharmacy_stock`) | `id` (PK auto), `pharmacy_id` (FK cascade), `medicine_id` (FK cascade), `status`, `quantity` (`>= 0`), `price` (`> 0`), `last_updated`, `last_updated_at`, `inventory_verified`, `inventory_verification_status`, `data_source`, `update_source`, `is_demo`; `Unique(pharmacy_id, medicine_id)` |
| `Reservation` (`reservations`) | `id` (PK), `code` (unique), `qr_token` (unique), `idempotency_key` (unique), `user_id` (FK SET NULL), `verified_at`, `verified_by_user_id`, `medicine_id`, `pharmacy_id`, snapshots of name/address/phone/price, `quantity > 0`, `unit_price > 0`, `total_price > 0`, `created_at` + `created_at_dt`, `pickup_deadline` + `expires_at_dt`, `patient_name`, `patient_phone`, `time_slot`, `status` |
| `User` (`users`) | `id` (PK), `role` (`patient`/`pharmacy_owner`), `name`, `email` (unique), `password_hash` (bcrypt), `pharmacy_id` (FK SET NULL), `pharmacy_name`, `is_active`, `created_at` |
| `Notification` (`notifications`) | `id`, `user_id` (FK cascade), `category`, `medicine_id`, `pharmacy_id`, `title`, `message`, `time`, `created_at_dt`, `read` |
| `SavedMedicine` (`saved_medicines`) | `id`, `user_id`, `medicine_id`, `alert_enabled`, `created_at`; `Unique(user_id, medicine_id)` |
| `AlertPreference` (`alert_preferences`) | `user_id` (PK/FK cascade), `in_app_alerts_enabled`, `notify_restock`, `notify_low_stock`, `notify_price_drop`, `verified_stores_only`, `updated_at` |
| `RevokedToken` (`revoked_tokens`) | `jti` (PK), `expires_at`, `revoked_at` (opportunistically pruned on logout) |
| `InventoryAuditLog` (`inventory_audit_logs`) | `id`, `pharmacy_id`, `medicine_id`, `changed_by_user_id`, `changed_by_name`, `changed_by_role`, `update_source`, `old_status/new_status`, `old_quantity/new_quantity`, `old_price/new_price`, `note`, `created_at` |

### 4.2 Auth / RBAC & Security Controls
- **Passwords:** `bcrypt` via `hash_password()` / `verify_password()`.
- **Sessions:** HS256 JWT stored in HttpOnly cookie (`medstash_access_token`) with `Authorization: Bearer` fallback; unique `jti` persisted to `revoked_tokens` on logout.
- **RBAC:** `get_current_user` (active user + non-revoked token); `require_pharmacy_owner` (role check + linked real pharmacy check). Strict cross-store ownership checks (`current_user.pharmacy_id != pharmacy_id`) on stock updates, audit history, QR verification, and reservation mutations.
- **Concurrency:** Conditional atomic SQL `UPDATE` on `PharmacyStock` creation/deduction and `Reservation` status transitions; `Idempotency-Key` support scoped per user.
- **Error Handling:** Global FastAPI `Exception` handler hides stack traces and returns `{"detail": "..."}` with status `500`.
- **CORS:** Env-driven `CORS_ORIGINS` + auto-appends `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`; `allow_credentials=True`.
- **Demo Gating:** `ENABLE_DEMO_LOGIN` forced `False` when `ENVIRONMENT == "production"`.

### 4.3 Security Gaps, Hardcoded URLs & Mismatches Found

| # | Severity | Area / File | Finding |
|---|---|---|---|
| **G1** | **High** | `backend/app/main.py` | **No rate limiting** on `/api/auth/login`, `/api/auth/register`, `/api/auth/demo-login`, or `/api/pharmacies/nearby` (external Overpass/Nominatim abuse risk). |
| **G2** | **High** | `AppContext.tsx:499`, `MapPage.tsx:302`, `SearchPage.tsx:339` | **Browser calls Nominatim directly** instead of proxying through backend geocoding endpoint with caching, rate limiting, and failover providers (violates Nominatim usage policy under multi-user traffic & lacks `User-Agent`). |
| **G3** | **High** | `backend/app/routers/pharmacies.py:130-275` | **No caching or circuit breaker** for Overpass/Nominatim calls; silently swallows exceptions (`except Exception: pass`) with zero observability of attempted providers or fallback usage. |
| **G4** | **Medium** | `backend/app/config.py:66-70` & `api/index.py` | **Vercel `/tmp/medstash.db` ephemeral SQLite** resets on serverless cold starts unless `DATABASE_URL` points to managed PostgreSQL (e.g., Render/Neon/Supabase). Also `ensure_schema_updates()` only runs for SQLite, not Postgres (no Alembic migrations!). |
| **G5** | **Medium** | `PharmacyOwnerDashboard.tsx:616` | **"Public Store Listing" route mismatch:** links to `/search?q=<pharmacy.name>`, which searches medicines only — returns empty results. Needs `/pharmacy/:id` or store filter param on `/search`. |
| **G6** | **Medium** | `backend/app/routers/pharmacies.py` & `SearchPage.tsx` | **Demo store radius leak:** `GET /api/pharmacies` returns Indiranagar demo stores globally regardless of user GPS (producing `1754 km` rows). No frontend toggle or server default hiding demo records outside radius when live OSM/real stores exist. |
| **G7** | **Medium** | `backend/app/main.py` | **Missing security headers middleware** on FastAPI/Render origin (present in `vercel.json`, absent when API runs standalone on Render) and no CSRF double-submit token check beyond `SameSite` + `X-Requested-With` header. |
| **G8** | **Low** | `backend/app/config.py:38`, `vite.config.ts:24`, `backend/run.py:10` | `localhost`/`127.0.0.1` appear **only** in dev defaults (`_default_origins`, Vite dev proxy, Uvicorn local runner). **No hardcoded prod localhost URLs in `src/`.** |
| **G9** | **Low** | `backend/app/routers/analytics.py`, `pharmacies.py` | Existing endpoints `/api/analytics/summary`, `/api/pharmacies/{id}/freshness`, `/api/pharmacies/search-area`, `/api/reservations/verify/{code}` are built but **unused** by frontend. `backend/app/routers/medicines.py` lacks **substitutes/salt lookup** endpoint and **external drug info** (OpenFDA / RxNorm) enrichment. |
| **G10** | **Low** | `src/data/mockData.ts` | Unused 2,775-line legacy static file remains in `src/`; candidate for removal or archival. |
| **G11** | **Low** | `backend/app/schemas.py` & `api.ts` | `api.ts` sends `lastUpdated` in `updateStock` and `data` in `register`, matching Pydantic cleanly; however `backend/app/routers/reservations.py` **does not enforce server-side expiry transitions** (`expires_at_dt < now` reservations stay `"Confirmed"` until manually cancelled — no auto-expiry job/sweep restoring stock!). |
| **G12** | **Low** | `backend/app/main.py` | Responses are returned as raw arrays/objects with no standardized envelope or `meta` provenance/failover telemetry. |

---

## 5. Unified Response Envelope Design (Phases 1–8 Target)

To add full multi-provider failover observability **without breaking existing frontend reads**, adopt a backwards-compatible envelope opt-in/dual strategy:

### 5.1 Canonical Envelope Schema

```ts
export interface AttemptedProvider {
  name: string;
  status: "ok" | "error" | "timeout" | "rate_limited" | "skipped";
  latencyMs?: number;
  error?: string;
}

export interface ResponseMeta {
  source: "live" | "fallback_api" | "cache" | "demo_seed";
  provider: string;
  fallbackUsed: boolean;
  attemptedProviders: AttemptedProvider[];
  cached: boolean;
  latencyMs: number;
  timestamp: string; // ISO-8601 UTC
}

export interface ApiEnvelope<T> {
  ok: boolean;
  data: T;
  error?: {
    code: string;
    message: string;
  };
  meta: ResponseMeta;
}
```

### 5.2 Backwards-Compatibility Strategy (Zero UI Breakage)
1. **Header / Versioned Opt-In During Transition:**
   - Support `?envelope=1` or `X-Response-Envelope: 1` (and expose new `/api/v2/*` or `/api/geo/*`, `/api/drugs/*` routes returning `ApiEnvelope<T>` natively).
   - Once `src/services/api.ts`'s `apiRequest<T>()` is updated to detect `"ok" in json && "meta" in json && "data" in json` and unwrap `json.data` (while surfacing `json.meta` on a lightweight metadata channel for badges/telemetry), flip the default cleanly without breaking a single page or test in `backend/tests/test_api.py`.
2. **Error Envelope Compatibility:**
   - Keep `detail` alongside `error: { code, message }` on `4xx/5xx` responses (`{ ok: false, data: null, error: { code, message }, detail: message, meta: {...} }`) until all clients and pytest assertions migrate.
3. **Standardized Meta Headers (always safe even for legacy unwrapped routes):**
   - `X-Data-Source: live|fallback_api|cache|demo_seed`
   - `X-Provider: <provider-name>`
   - `X-Cache: HIT|MISS`
   - `X-Request-Id: <uuid>`

### 5.3 Recommended New Backend Endpoints (Phases 1–8)
- `GET /api/geo/reverse?lat=&lng=` — Backend proxy for reverse geocoding with caching + multi-provider failover (Nominatim → Photon → BigDataCloud → coordinate fallback).
- `GET /api/geo/search?q=&limit=` — Backend proxy for locality search (Nominatim → Photon → OpenCage/LocationIQ if keyed).
- `GET /api/medicines/{id}/substitutes` — Same-salt generic alternatives + estimated price comparison.
- `GET /api/medicines/{id}/external-info` — Optional OpenFDA / RxNorm / DailyMed enrichment cached in DB/TTL store.
- `GET /api/pharmacies/{id}/listing` (or `/store/:id` frontend route) — Fixes `PharmacyOwnerDashboard` "Public Store Listing" broken link.
- `POST /api/reservations/expire-stale` (or automatic sweep on read/write) — Releases stock held by reservations past `expires_at_dt`.

---

## 6. Recommended Optional External Environment Keys (Failover Chains)

All keys below are **optional**, **never hardcoded**, and read solely from environment variables via `backend/app/config.py`. Zero-key free providers remain first/fallback defaults so local dev works out of the box.

| Capability | Primary (Zero-Key / Free) | Optional Keyed Failover Env Keys |
|---|---|---|
| **Reverse / Forward Geocoding** | OpenStreetMap Nominatim, Photon (`photon.komoot.io`) | `LOCATIONIQ_API_KEY`, `OPENCAGE_API_KEY`, `GEOAPIFY_API_KEY`, `MAPBOX_ACCESS_TOKEN` |
| **Nearby Pharmacy POI Discovery** | OpenStreetMap Overpass API, Nominatim | `GEOAPIFY_API_KEY`, `FOURSQUARE_API_KEY`, `GOOGLE_PLACES_API_KEY` |
| **Drug Catalog / Salt / Safety Info** | Local MedStash DB, OpenFDA (no key needed, higher quota with key), RxNorm/NLM (free) | `OPENFDA_API_KEY` |
| **Distributed Cache / Rate Limiting** | In-process TTL dict (single-instance dev) | `REDIS_URL` / `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |
| **Production Database** | Local SQLite (`backend/medstash.db`) | `DATABASE_URL` (PostgreSQL — strongly recommended for Vercel/Render persistence) |
| **Observability & Error Tracking** | Structured Python logging + `X-Request-Id` | `SENTRY_DSN`, `LOG_LEVEL` |
| **HTTP Client Policy** | — | `OUTBOUND_HTTP_TIMEOUT_SECONDS` (default `4.5`), `GEOCODE_USER_AGENT`, `CACHE_TTL_SECONDS` |
| **Security & Sessions (existing)** | Dev-only defaults | `SECRET_KEY` (required in prod), `CORS_ORIGINS`, `COOKIE_SECURE`, `COOKIE_SAMESITE`, `ENVIRONMENT`, `SEED_DEMO_DATA`, `ENABLE_DEMO_LOGIN` |
