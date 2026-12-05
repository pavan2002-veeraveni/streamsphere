# StreamSphere Codebase Audit & Overview

## 1. Initial Repository Audit (Phase 1)

An audit of `c:\Users\chinn\Downloads\streamsphere` was conducted prior to creating any application code.

### Audit Findings
1. **Root Directory**: Contained only `.vscode/settings.json` (workspace file exclusions). No application source files, package manifests, database schemas, or Docker configurations existed.
2. **Version Control**: No local `.git` repository existed inside `streamsphere` (an ancestor directory held an unrelated `.git` folder). A dedicated repository was initialized via `git init` in `streamsphere`.
3. **Existing Applications**: None (`apps/frontend`, `apps/backend`, `apps/media-service` were absent).
4. **Package Dependencies**: No root `package.json`, `requirements.txt`, or lockfiles existed.
5. **Database & Migrations**: No Prisma schema, SQL migrations, or seed scripts existed. PostgreSQL 18 and 19 binaries exist on the host (`C:\Program Files\PostgreSQL`), while `psql` and `redis-server` were not on the default shell `PATH`.
6. **Authentication, APIs, UI, Media Processing, Tests, Docker**: None existed; greenfield implementation required across all layers.
7. **Host Tooling Observed**:
   - Node.js `v24.13.0`, npm `11.6.2`
   - Python `3.13.15`, pip `26.3`
   - `docker`, `ffmpeg`, `psql`, and `redis-server` are not available on the current terminal `PATH`.

### Audit Decisions
- Preserve `.vscode/settings.json` untouched.
- Establish a clean monorepo under `apps/frontend`, `apps/backend`, `apps/media-service`, `infrastructure/`, `docs/`, `postman/`, and `.github/workflows/`.
- Configure Dockerfiles and `docker-compose.yml` for full containerized deployment while ensuring local test suites (Vitest, Supertest, Pytest, Playwright) can run reliably against real adapters and test databases/services.

---

## 2. Project Overview

**StreamSphere** is a full-stack educational OTT video streaming, content catalog management, playback entitlement, media processing, and subscription management platform.

### Core Capabilities
- **Viewer Portal**: Browse, search, category/genre filtering, personalized recommendations, watch authorized media with resume playback, playlist management, watch history, device management, and self-service subscription management.
- **Content Editor Portal**: Create/edit catalog items, metadata, cast, tags, categories, genres, preview content, and submit for publication.
- **Media Operations Portal**: Upload raw media assets, monitor BullMQ processing queues, inspect logs/thumbnails/renditions, and retry failed jobs.
- **Subscription Support Portal**: Search users, inspect subscription history, entitlement rules/events, sandbox payment transactions, and audit logs.
- **Admin Portal**: Platform overview analytics, user & role management, catalog publishing, media & processing oversight, subscription management, audit viewer, and system settings.

---

## 3. Repository Structure

```text
streamsphere/
├── apps/
│   ├── frontend/          # Next.js App Router (React, TypeScript, Tailwind CSS)
│   ├── backend/           # Express.js REST API, BullMQ workers, Prisma ORM
│   └── media-service/     # Python 3 FastAPI media processing, recommendations & analytics
├── infrastructure/
│   ├── docker/            # Service build helpers & init scripts
│   ├── nginx/             # HTTPS / reverse-proxy config
│   ├── monitoring/        # Health & metrics configuration
│   ├── storage/           # Local sandbox object storage root
│   └── scripts/           # Backup, restore & incident simulation scripts
├── docs/
│   ├── architecture/      # Supplementary architecture diagrams
│   ├── database/          # Backup & restore runbooks
│   ├── api/               # OpenAPI & error code reference
│   ├── assessments/       # Evidence & walkthroughs for Assessments 01–15
│   ├── deployment/        # Deployment & Git workflow guides
│   └── troubleshooting/   # Incident simulation runbooks (Assessment 15)
├── postman/
│   └── StreamSphere.postman_collection.json
├── .github/workflows/     # CI/CD pipelines
├── docker-compose.yml
├── .env.example
└── *.md                   # Core engineering documentation
```

---

## 4. Service Architectures

### 4.1 Frontend (`apps/frontend`)
- **Framework**: Next.js 15 App Router with TypeScript strict mode and Tailwind CSS.
- **Data Fetching & State**: TanStack Query (`@tanstack/react-query`) + Axios client with automatic JWT access-token attachment and refresh-token rotation queue.
- **Forms & Validation**: React Hook Form + Zod schemas.
- **Visualizations & Media**: Recharts for analytics dashboards, Lucide React icons, `hls.js` + HTML5 `<video>` player integrated with backend playback authorization and heartbeat endpoints.
- **Boundary Rule**: Communicates exclusively with the Express REST API (`/api/v1`). Never connects directly to PostgreSQL, Redis, private storage, or FastAPI.

### 4.2 Backend (`apps/backend`)
- **Runtime**: Node.js + Express.js + TypeScript (`strict: true`).
- **ORM & Data**: Prisma ORM with PostgreSQL (`prisma/schema.prisma`, migrations, `seed.ts`).
- **Async & Caching**: Redis + BullMQ (`media-processing` queue with exponential backoff, idempotency keys, and `job_failures` tracking).
- **Security**: Argon2/bcrypt password hashing, JWT access tokens, rotating hashed refresh tokens with family-revocation on replay, RBAC + resource ownership checks, HMAC-signed short-lived playback tokens, rate limiting, Helmet, CORS, Zod validation, Pino structured logging with correlation IDs.
- **Integrations**: Local Object Storage adapter, Signed Playback URL/Gateway adapter, Sandbox Payment adapter with HMAC webhook verification, Console/File Email Notification adapter.

### 4.3 Python Service (`apps/media-service`)
- **Framework**: FastAPI + Pydantic v2 + HTTPX + Pillow + Pytest.
- **Media Processing**: File magic-byte & MIME validation, metadata extraction (`ffprobe` with documented binary/MP4-box + Pillow fallback when FFmpeg is absent), thumbnail generation (`ffmpeg` with Pillow poster/thumbnail synthesis fallback), and HLS/rendition descriptor generation.
- **Recommendations**: Explainable weighted multi-signal scoring engine (genre affinity, category affinity, watch completion weight, recency decay, popularity, plus cold-start fallback).
- **Analytics**: Watch event aggregation, completion rates, and content performance scoring.
- **Boundary Rule**: Never mutates authoritative Express/PostgreSQL subscription, entitlement, or playback records; communicates via authenticated service-to-service HTTP contracts (`X-Service-Token`).

---

## 5. Environment Configuration & Commands

Copy `.env.example` to `.env` in root and app folders as needed. Key variables:
- `DATABASE_URL`: PostgreSQL connection string
- `REDIS_URL`: Redis connection string
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PLAYBACK_SIGNING_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `INTERNAL_SERVICE_TOKEN`
- `MEDIA_SERVICE_URL`: e.g. `http://localhost:8000`
- `STORAGE_LOCAL_ROOT`: Local object storage path
- `NEXT_PUBLIC_API_URL`: Express API base URL (e.g. `http://localhost:4000/api/v1`)

### Execution Commands
- **Backend**: `cd apps/backend && npm run dev` | `npm test` | `npm run build`
- **Worker**: `cd apps/backend && npm run worker`
- **Media Service**: `cd apps/media-service && uvicorn app.main:app --port 8000` | `pytest`
- **Frontend**: `cd apps/frontend && npm run dev` | `npm test` | `npm run build`
- **Docker Compose**: `docker compose up --build`
