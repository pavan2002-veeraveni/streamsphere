# StreamSphere System Design

## 1. System Context Diagram

```mermaid
flowchart LR
    Viewer["Viewer / Editor / Ops / Support / Admin\n(Next.js Browser Client)"]
    Nginx["Nginx Reverse Proxy\n(HTTPS / Rate Limit)"]
    Frontend["Frontend App\n(Next.js App Router)"]
    Backend["Core Backend API\n(Express + TypeScript)"]
    Worker["BullMQ Media Worker\n(Node.js)"]
    MediaSvc["Python Media & AI Service\n(FastAPI)"]
    PG[("PostgreSQL\nAuthoritative System of Record")]
    Redis[("Redis\nQueues, Cache, Revocation")]
    Storage[("Object Storage\nPrivate Media & Thumbnails")]
    Payment["Payment Sandbox\nWebhook Simulator"]

    Viewer --> Nginx
    Nginx --> Frontend
    Nginx --> Backend
    Frontend -->|"REST /api/v1 (JWT)"| Backend
    Backend --> PG
    Backend --> Redis
    Backend -->|"Signed Stream Gateway"| Storage
    Backend -->|"Service HTTP (X-Service-Token)"| MediaSvc
    Backend <-->|"Checkout & Signed Webhooks"| Payment
    Redis -->|"BullMQ Jobs"| Worker
    Worker --> PG
    Worker -->|"Process Media"| MediaSvc
    Worker --> Storage
    MediaSvc --> Storage
```

---

## 2. Service Boundaries & Ownership

| Service | Owns | Must NOT Own |
| :--- | :--- | :--- |
| **Next.js Frontend** | UI state, client routing, form UX, video player UI | Direct DB/Redis queries, private bucket access, entitlement decisions |
| **Express Backend** | Users, RBAC, catalog, assets, uploads, jobs, playback sessions, tokens, watch progress, playlists, subscriptions, entitlements, devices, audit logs | CPU-bound media inspection/thumbnailing, ranking algorithms |
| **FastAPI Media Service** | File validation, metadata extraction, thumbnail generation, explainable recommendations, viewing analytics aggregation | Authoritative business records (subscriptions, entitlements, playback sessions) |
| **PostgreSQL** | Durable relational system of record | Ephemeral job queues |
| **Redis** | BullMQ queues, short-lived playback/revocation cache, rate-limit counters, catalog response cache | Permanent system of record |

---

## 3. Authentication & Token Rotation Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant API as Express Auth API
    participant DB as PostgreSQL

    C->>API: POST /api/v1/auth/login (email, password, deviceFingerprint)
    API->>DB: Verify user status & bcrypt password hash
    API->>DB: Upsert user_devices & create login_session + refresh_token (familyId)
    API-->>C: accessToken (15m JWT) + refreshToken (httpOnly cookie / body)

    C->>API: POST /api/v1/auth/refresh
    API->>DB: Lookup hashed refreshToken
    alt Token already revoked (Replay!)
        API->>DB: Revoke ENTIRE token family + active sessions
        API-->>C: 401 REFRESH_TOKEN_REUSE_DETECTED
    else Valid unrevoked token
        API->>DB: Mark old token revoked, issue rotated token in same family
        API-->>C: New accessToken + new refreshToken
    end
```

---

## 4. Critical Playback Authorization & Entitlement Security Flow

Protected content **never** uses static public URLs. Media files reside in private object storage and are streamed strictly through the Express Protected Media Gateway (`/api/v1/playback/stream/:sessionId/...`).

```mermaid
sequenceDiagram
    participant P as Video Player
    participant API as Express Playback API
    participant DB as PostgreSQL
    participant Redis as Redis Cache
    participant Store as Private Object Storage

    P->>API: POST /api/v1/playback/sessions { contentId, deviceId }
    API->>DB: Check user active, content PUBLISHED
    API->>DB: Evaluate entitlement_rules & active subscription
    alt Subscription expired or missing tier
        API->>DB: Record entitlement_event (DENIED)
        API-->>P: 403 ENTITLEMENT_DENIED
    end
    API->>DB: Count ACTIVE non-expired sessions for user (concurrent device limit)
    alt Device limit exceeded
        API-->>P: 403 CONCURRENT_DEVICE_LIMIT_EXCEEDED
    end
    API->>DB: Create playback_session + playback_token (jti, short TTL e.g. 120s)
    API-->>P: { sessionId, playbackToken, streamUrl }

    P->>API: GET /api/v1/playback/stream/:sessionId/media?token=...
    API->>API: Verify HMAC/JWT signature + sessionId/contentId binding
    API->>Redis: Check jti/session revocation list
    API->>DB: Re-verify session ACTIVE & subscription still valid/non-expired
    alt Subscription expired AFTER token was issued OR session revoked
        API->>DB: Revoke session + log entitlement_event (EXPIRED_MID_SESSION)
        API-->>P: 403 SUBSCRIPTION_EXPIRED
    end
    API->>Store: Read byte range / HLS segment
    Store-->>P: Stream bytes (206 Partial Content / 200)
```

---

## 5. Asynchronous Media Upload & Processing Pipeline

1. **Initiate Upload**: Editor/Media Ops calls `POST /api/v1/media/uploads` (creates `upload_sessions` + `media_assets` in `PENDING`).
2. **Upload Binary**: Client uploads binary to `PUT /api/v1/media/uploads/:id/binary`; backend validates MIME type, file size limit, and magic bytes, then persists to Private Object Storage (`UPLOADING` -> `UPLOADED`).
3. **Complete & Enqueue**: `POST /api/v1/media/uploads/:id/complete` creates a `processing_jobs` record (`QUEUED`) with a unique `idempotencyKey` and dispatches to BullMQ (`media-processing`). Duplicate completion requests return the existing job without re-enqueueing.
4. **Worker Execution**: `mediaWorker` marks job `PROCESSING`, writes `processing_logs`, calls FastAPI `/api/v1/process/orchestrate` with timeout protection (`X-Service-Token`).
5. **FastAPI Processing**: Validates container/magic bytes, extracts duration/dimensions/codec, creates thumbnails and rendition descriptors in storage.
6. **Completion / Failure**: Worker updates `media_assets`, `media_thumbnails`, `media_renditions`, `storage_objects` and sets `COMPLETED`. On failure, BullMQ retries with exponential backoff; exhausted retries persist a `job_failures` record and mark job `FAILED` (never silently succeeding).

---

## 6. Subscription Lifecycle & Payment Sandbox

- **Plans**: Free (`FREE`, 1 stream, SD), Basic Monthly (`BASIC_MONTHLY`, 2 streams, HD), Pro Annual (`PRO_ANNUAL`, 4 streams, UHD/4K), plus configurable trial periods.
- **States**: `TRIALING`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`.
- **Server-Side Authority**: Checkout creates a `PENDING` `subscription_transactions` record. Activation happens **only** via verified server-side webhook (`POST /api/v1/subscriptions/webhooks/:provider` with HMAC-SHA256 `X-Webhook-Signature` and `webhook_events` idempotency table) or validated sandbox capture endpoint.

---

## 7. Recommendation Engine Architecture

Implemented in FastAPI (`apps/media-service/app/recommendations/engine.py`) using transparent, explainable rule-based weighted scoring (explicitly documented as deterministic multi-factor scoring, not ML training):
- **Signals**: Genre overlap (0.35), Category overlap (0.25), Normalized popularity (0.20), Recency decay (0.10), Completion-rate quality boost (0.10), minus already-completed penalty.
- **Cold-Start Fallback**: When a user has zero watch history, ranks published content by weighted popularity + recency + featured boost, returning explanation tags for every item.

---

## 8. Error Handling, Observability & Design Trade-offs

- **Correlation IDs**: Every request receives `X-Request-Id` attached to Pino logs and JSON error envelopes.
- **Health Endpoints**: `/health` (liveness) and `/ready` (checks PostgreSQL, Redis, and storage readiness).
- **Trade-offs**:
  1. *Local Object Storage + Sandbox Payment Adapter*: Enables deterministic local/CI testing without external cloud bills while preserving clean adapter interfaces (`StorageAdapter`, `CdnSignerAdapter`, `PaymentAdapter`, `EmailAdapter`) for S3/CloudFront/Stripe swaps.
  2. *Rule-Based Explainable Ranking vs. Collaborative Filtering Matrix Factorization*: Deterministic, zero cold-start opacity, fast (<5ms), and easily auditable in FastAPI tests.
  3. *MP4/Media Fallback Processing when FFmpeg binary is absent*: Uses `ffprobe`/`ffmpeg` when installed on PATH/Docker, and falls back to a documented pure-Python binary inspector + Pillow thumbnail synthesizer so unit/integration tests and Windows local execution succeed without silent faking.
