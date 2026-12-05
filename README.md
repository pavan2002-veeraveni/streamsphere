# StreamSphere OTT Streaming Platform

Full-stack educational OTT video streaming, content management, playback entitlement, media processing, and subscription management platform.

## Architecture
- **Frontend (`apps/frontend`)**: Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, HLS.js.
- **Core Backend (`apps/backend`)**: Express.js, TypeScript, Prisma ORM, PostgreSQL, Redis, BullMQ, JWT + rotating refresh tokens, HMAC signed playback gateway, Swagger/OpenAPI.
- **Media & Intelligence Service (`apps/media-service`)**: Python 3, FastAPI, Pydantic, Pillow, FFmpeg (with documented pure-Python fallback), explainable recommendation engine, viewing analytics aggregator.

## Quick Start (Docker Compose)
```bash
cp .env.example .env
docker compose up --build -d
docker compose exec backend npx prisma db seed
```
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:4000/api/v1`
- Swagger UI: `http://localhost:4000/api/v1/docs`
- FastAPI Docs: `http://localhost:8000/docs`

## Local Development (Per Service)
1. **Backend**:
   ```bash
   cd apps/backend
   npm install
   npx prisma generate
   npm run dev
   ```
2. **Media Service**:
   ```bash
   cd apps/media-service
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\uvicorn.exe app.main:app --port 8000
   ```
3. **Frontend**:
   ```bash
   cd apps/frontend
   npm install
   npm run dev
   ```

## Demo Accounts (Seeded Password: `StreamSphere123!`)
- `viewer.pro@streamsphere.local` (Active Pro Annual)
- `viewer.basic@streamsphere.local` (Active Basic Monthly)
- `viewer.free@streamsphere.local` (Free Tier)
- `viewer.expired@streamsphere.local` (Expired Subscription)
- `editor@streamsphere.local` (Content Editor)
- `ops@streamsphere.local` (Media Operations)
- `support@streamsphere.local` (Subscription Support)
- `admin@streamsphere.local` (Administrator)

## Testing Commands
- **Backend**: `cd apps/backend && npm test`
- **Python Media Service**: `cd apps/media-service && .\.venv\Scripts\python.exe -m pytest -v`
- **Frontend**: `cd apps/frontend && npm run typecheck && npm test && npm run build`

## Documentation Index
- [CODEBASE.md](file:///C:/Users/chinn/Downloads/streamsphere/CODEBASE.md)
- [SYSTEM_DESIGN.md](file:///C:/Users/chinn/Downloads/streamsphere/SYSTEM_DESIGN.md)
- [DATABASE_SCHEMA.md](file:///C:/Users/chinn/Downloads/streamsphere/DATABASE_SCHEMA.md)
- [API_DOCUMENTATION.md](file:///C:/Users/chinn/Downloads/streamsphere/API_DOCUMENTATION.md)
- [IMPLEMENTATION_PLAN.md](file:///C:/Users/chinn/Downloads/streamsphere/IMPLEMENTATION_PLAN.md)
- [ASSESSMENT_TRACKER.md](file:///C:/Users/chinn/Downloads/streamsphere/ASSESSMENT_TRACKER.md)
- [Incident Runbooks](file:///C:/Users/chinn/Downloads/streamsphere/docs/troubleshooting/INCIDENT_RUNBOOKS.md)
- [Deployment Guide](file:///C:/Users/chinn/Downloads/streamsphere/docs/deployment/DEPLOYMENT.md)
- [Git Workflow](file:///C:/Users/chinn/Downloads/streamsphere/docs/deployment/GIT_WORKFLOW.md)
