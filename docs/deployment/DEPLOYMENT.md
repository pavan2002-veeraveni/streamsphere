# StreamSphere Deployment Guide (Assessment 14)

> **Honesty Note**: This repository provides verified build artifacts, Dockerfiles, Docker Compose orchestration, Nginx TLS proxy config, and CI/CD workflows. No live remote production server was provisioned in this local session.

## 1. Local & Staging Docker Compose Deployment
1. Copy `.env.example` to `.env` and replace all secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PLAYBACK_SIGNING_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `INTERNAL_SERVICE_TOKEN`).
2. Start all services:
   ```bash
   docker compose up --build -d
   ```
3. Seed initial catalog, roles, plans, and synthetic users:
   ```bash
   docker compose exec backend npx prisma db seed
   ```
4. Verify health & readiness:
   - Express API: `http://localhost:4000/health` and `http://localhost:4000/ready`
   - OpenAPI Docs: `http://localhost:4000/api/v1/docs`
   - FastAPI Media Service: `http://localhost:8000/health`
   - Frontend: `http://localhost:3000`

## 2. HTTPS / TLS Configuration
Place TLS certificates (`fullchain.pem` and `privkey.pem`) inside `infrastructure/nginx/certs/` and uncomment the TLS `server` block in [nginx.conf](file:///C:/Users/chinn/Downloads/streamsphere/infrastructure/nginx/nginx.conf).

## 3. Resource Limits & Worker Shutdown
- `media-service` is capped at `1.0` CPU / `1G` RAM in `docker-compose.yml`.
- `worker` (BullMQ) is capped at `1.0` CPU / `768M` RAM with `stop_grace_period: 30s` and handles `SIGTERM`/`SIGINT` cleanly.

## 4. Monitoring & Observability
- Pino structured JSON logs with secret redaction (`authorization`, `password`, `refreshToken`, `playbackToken`) and `X-Request-Id` correlation headers.
- Readiness probes verify PostgreSQL (`SELECT 1`), Redis (`PING`), and object storage writability.
