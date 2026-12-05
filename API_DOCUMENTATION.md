# StreamSphere REST API Documentation

**Base URL**: `/api/v1`  
**Swagger / OpenAPI UI**: `GET /api/v1/docs` (OpenAPI 3.0 JSON at `GET /api/v1/docs.json`)  
**Postman Collection**: [StreamSphere.postman_collection.json](file:///C:/Users/chinn/Downloads/streamsphere/postman/StreamSphere.postman_collection.json)

---

## 1. Standard Envelopes

### Success Envelope
```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": {},
  "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```

### Error Envelope
```json
{
  "success": false,
  "message": "Subscription expired or missing required tier",
  "error": {
    "code": "ENTITLEMENT_DENIED",
    "details": []
  },
  "requestId": "req-9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"
}
```

### Common Error Codes
`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `TOKEN_EXPIRED` (401), `REFRESH_TOKEN_REUSE_DETECTED` (401), `FORBIDDEN` (403), `ENTITLEMENT_DENIED` (403), `SUBSCRIPTION_EXPIRED` (403), `CONCURRENT_DEVICE_LIMIT_EXCEEDED` (403), `RESOURCE_NOT_FOUND` (404), `CONFLICT` (409), `DUPLICATE_JOB` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500), `STORAGE_UNAVAILABLE` (503).

---

## 2. Authentication & Authorization

- Pass `Authorization: Bearer <accessToken>` on protected endpoints.
- Roles: `VIEWER`, `CONTENT_EDITOR`, `MEDIA_OPS`, `SUBSCRIPTION_SUPPORT`, `ADMIN`.

### Auth Endpoints
| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public | Register Viewer account (`email`, `password`, `fullName`) |
| `POST` | `/auth/login` | Public | Login & issue access + rotating refresh token |
| `POST` | `/auth/refresh` | Public | Rotate refresh token (revokes family on replay) |
| `POST` | `/auth/logout` | Auth | Revoke refresh token & active login session |
| `GET` | `/auth/me` | Auth | Current user profile, roles, permissions, active subscription |
| `GET` | `/auth/devices` | Auth | List registered user devices |
| `DELETE` | `/auth/devices/:deviceId` | Auth | Revoke device and terminate its playback sessions |

---

## 3. Catalog, Categories & Metadata

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/catalog` | Public/Optional | Paginated catalog with `q`, `category`, `genre`, `language`, `type`, `sort` |
| `GET` | `/catalog/featured` | Public | Featured hero & spotlight items |
| `GET` | `/catalog/trending` | Public | Trending content by views & popularity |
| `GET` | `/catalog/recommended` | Optional Auth | Personalized ranking via FastAPI (cold-start fallback for guests/new users) |
| `GET` | `/catalog/:id` | Public/Optional | Detailed content, cast, metadata, categories, genres, primary media status |
| `GET` | `/catalog/:id/similar` | Public | Similar content recommendations via FastAPI |
| `POST` | `/catalog` | `CONTENT_EDITOR`, `ADMIN` | Create content item (`DRAFT`) |
| `PUT` | `/catalog/:id` | `CONTENT_EDITOR`, `ADMIN` | Update content & metadata |
| `DELETE` | `/catalog/:id` | `ADMIN` | Soft delete content |
| `POST` | `/catalog/:id/submit-review` | `CONTENT_EDITOR`, `ADMIN` | Move `DRAFT` -> `IN_REVIEW` |
| `POST` | `/catalog/:id/publish` | `ADMIN`, `CONTENT_EDITOR` | Publish content with attached completed media asset |
| `GET` | `/categories` | Public | List categories & genres |
| `POST` | `/categories` | `CONTENT_EDITOR`, `ADMIN` | Create category |
| `PUT` | `/categories/:id` | `CONTENT_EDITOR`, `ADMIN` | Update category |
| `DELETE` | `/categories/:id` | `ADMIN` | Delete category |

---

## 4. Media Uploads & Processing

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/media/uploads` | `MEDIA_OPS`, `CONTENT_EDITOR`, `ADMIN` | Initiate upload session |
| `PUT` | `/media/uploads/:id/binary` | `MEDIA_OPS`, `CONTENT_EDITOR`, `ADMIN` | Upload media binary to private storage |
| `GET` | `/media/uploads/:id` | `MEDIA_OPS`, `CONTENT_EDITOR`, `ADMIN` | Inspect upload session status |
| `POST` | `/media/uploads/:id/complete` | `MEDIA_OPS`, `CONTENT_EDITOR`, `ADMIN` | Complete upload & enqueue BullMQ processing job (idempotent) |
| `GET` | `/media/assets` | `MEDIA_OPS`, `CONTENT_EDITOR`, `ADMIN` | List media assets & processing state |
| `GET` | `/media/assets/:id` | `MEDIA_OPS`, `CONTENT_EDITOR`, `ADMIN` | Inspect asset, renditions, thumbnails, storage objects |
| `GET` | `/media/processing/:id` | `MEDIA_OPS`, `ADMIN` | Inspect processing job & logs |
| `POST` | `/media/processing/:id/retry` | `MEDIA_OPS`, `ADMIN` | Retry failed processing job |

---

## 5. Playback Authorization, Streaming & Watch Progress

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/playback/sessions` | Auth | Evaluate subscription entitlement + device limit, create session & short-lived signed token |
| `POST` | `/playback/authorize` | Auth | Re-authorize / refresh signed playback token for an active session |
| `GET` | `/playback/stream/:sessionId/media` | Signed Token | Protected media delivery boundary (supports HTTP Range `206`); validates token, revocation, and live subscription state |
| `GET` | `/playback/stream/:sessionId/manifest.m3u8` | Signed Token | Protected HLS playlist gateway |
| `POST` | `/playback/heartbeat` | Auth | Renew active session lease & re-check subscription entitlement |
| `POST` | `/playback/progress` | Auth | Persist `positionSeconds`, `durationSeconds`, completion state, and `watch_history` |
| `POST` | `/playback/sessions/:id/revoke` | Auth (Owner/Admin) | Immediately revoke playback session and tokens |
| `GET` | `/playback/history` | Auth | Paginated user watch history |
| `GET` | `/playback/continue-watching` | Auth | In-progress items ordered by `lastWatchedAt` |

---

## 6. Playlists

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/playlists` | Auth | List user's playlists (plus public discovery when `?scope=public`) |
| `POST` | `/playlists` | Auth | Create playlist |
| `GET` | `/playlists/:id` | Optional Auth | Read playlist (enforces owner check for `PRIVATE` playlists) |
| `PUT` | `/playlists/:id` | Auth (Owner) | Update playlist name, description, visibility |
| `DELETE` | `/playlists/:id` | Auth (Owner) | Soft delete playlist |
| `POST` | `/playlists/:id/items` | Auth (Owner) | Add content item (duplicate prevention) |
| `DELETE` | `/playlists/:id/items/:itemId` | Auth (Owner) | Remove content item |

---

## 7. Subscriptions & Payment Sandbox

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/subscriptions/plans` | Public | List active subscription plans |
| `POST` | `/subscriptions` | Auth | Subscribe / upgrade plan (creates pending tx + sandbox checkout or free activation) |
| `GET` | `/subscriptions/current` | Auth | Current subscription & computed entitlement summary |
| `GET` | `/subscriptions/history` | Auth | Subscription & transaction history |
| `POST` | `/subscriptions/cancel` | Auth | Cancel at period end or immediately |
| `POST` | `/subscriptions/webhooks/:provider` | HMAC Signature | Idempotent payment webhook (`payment.succeeded`, `payment.failed`, `subscription.expired`) |
| `GET` | `/support/users` | `SUBSCRIPTION_SUPPORT`, `ADMIN` | Search users & inspect subscriptions, transactions, entitlement events |

---

## 8. Analytics, Admin & Health

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/analytics/overview` | `ADMIN`, `CONTENT_EDITOR`, `MEDIA_OPS` | KPI totals (users, views, active subscriptions, job health) |
| `GET` | `/analytics/viewing` | `ADMIN`, `CONTENT_EDITOR` | Viewing trends & completion metrics |
| `GET` | `/analytics/content-performance` | `ADMIN`, `CONTENT_EDITOR` | Top performing titles |
| `GET` | `/analytics/subscriptions` | `ADMIN`, `SUBSCRIPTION_SUPPORT` | Plan breakdown & revenue sandbox totals |
| `GET` | `/analytics/processing` | `ADMIN`, `MEDIA_OPS` | Queue & processing success/failure breakdown |
| `GET` | `/admin/users` | `ADMIN` | Manage users & role assignments |
| `GET` | `/admin/audit-logs` | `ADMIN`, `SUBSCRIPTION_SUPPORT` | Paginated audit trail |
| `GET` / `PUT` | `/admin/settings` | `ADMIN` | Platform system settings |
| `GET` | `/health` | Public | Liveness probe |
| `GET` | `/ready` | Public | Readiness probe (DB, Redis, Storage) |
