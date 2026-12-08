# MedStash Deployment & Database Migration Guide

## 1. Frontend Deployment (Vercel)

- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Routing & Headers:** Configured in [`vercel.json`](./vercel.json) with SPA fallback (`/((?!api/).*) -> /index.html`) and baseline security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
- **Environment Variable (`VITE_API_URL`):**
  - Local dev (`npm run dev`): leave empty so Vite proxies `/api` to `http://127.0.0.1:8000`.
  - Production: set `VITE_API_URL` to your HTTPS FastAPI origin (for example `https://medstash-api.onrender.com`), **or** add a Vercel `/api/:path*` destination rewrite to keep cookies strictly first-party under browsers that block third-party cookies.

## 2. Backend Deployment (FastAPI on Render / Container Host)

- Blueprint provided in [`render.yaml`](./render.yaml) (no secrets hardcoded).
- Required production environment variables (see [`backend/.env.example`](./backend/.env.example)):
  - `ENVIRONMENT=production`
  - `SECRET_KEY` (long cryptographically random string; startup fails cleanly if unset/placeholder in production)
  - `DATABASE_URL` (managed PostgreSQL connection string)
  - `CORS_ORIGINS=https://your-vercel-domain.vercel.app`
  - `COOKIE_SECURE=true`
  - `COOKIE_SAMESITE=none` (for cross-origin Vercel + API hosting; use `lax` if same-origin proxied)
  - `SEED_DEMO_DATA=false`
  - `ENABLE_DEMO_LOGIN=false` (hard-disabled whenever `ENVIRONMENT=production`)

## 3. SQLite vs PostgreSQL Production Assessment & Zero-Data-Loss Migration

SQLite is suitable for local development and single-instance academic verification (`WAL` mode + `busy_timeout=5000` configured), **not** for production hosting on ephemeral/serverless filesystems (Vercel) or multi-worker deployments due to:
1. Ephemeral container filesystems wiping `medstash.db` on redeploy/restart.
2. Single-writer lock contention under concurrent inventory/reservation traffic.

MedStash supports PostgreSQL directly via `DATABASE_URL` (`postgresql+psycopg://...`, automatically normalizing `postgres://` and enabling `pool_pre_ping=True`).

### Zero-Data-Loss Migration Steps (SQLite -> PostgreSQL)

1. Provision a managed PostgreSQL database and export its connection URL cleanly in your shell (`export DATABASE_URL="postgresql+psycopg://..."`).
2. Put the backend into read-only maintenance or stop writes briefly so no new reservations occur mid-copy.
3. Run a dry run first:
   ```bash
   python backend/scripts/migrate_sqlite_to_postgres.py --dry-run --target "$DATABASE_URL"
   ```
4. Execute the live idempotent migration (copies all 10 tables in foreign-key dependency order without dropping existing rows):
   ```bash
   python backend/scripts/migrate_sqlite_to_postgres.py --target "$DATABASE_URL"
   ```
5. Verify table row counts printed by the script match `source_count == inserted_count + skipped_existing`, then point the deployed FastAPI service's `DATABASE_URL` to PostgreSQL and verify `/api/health`.
