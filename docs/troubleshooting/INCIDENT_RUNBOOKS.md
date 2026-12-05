# StreamSphere Incident Simulation Runbooks (Assessment 15)

All 5 mandatory incidents have reproducible scripts/tests and documented root-cause fixes.

---

## Incident 01 – Failed Transcoding Job
- **Reproduction**: Upload corrupt/non-MP4 bytes (`NOT_AN_MP4_FILE_DATA`) or pass `simulate_failure=True` to `orchestrate_processing` / `processMediaJobRecord`.
- **Logs Observed**:
  - FastAPI returns `status: "FAILED"` with `validation.errors: ["Unrecognized or corrupt media container signature (magic bytes mismatch)"]` or raises `RuntimeError`.
  - Express `mediaWorker` writes `ProcessingLog` (`level: "ERROR"`) and `JobFailure` row, setting `ProcessingJob.status = "FAILED"` and `MediaAsset.status = "FAILED"`.
- **Root Cause**: Corrupt binary upload or upstream FFmpeg exit error without magic-byte pre-validation.
- **Fix & Prevention**:
  - Pre-validate container magic bytes in `app/processors/validator.py` and reject empty/unsupported uploads in `PUT /api/v1/media/uploads/:id/binary`.
  - Never silently mark failed jobs as `COMPLETED`; expose `POST /api/v1/media/processing/:id/retry` for controlled recovery.
- **Regression Test**: `test_rejects_corrupt_or_spoofed_file` (Pytest) and `worker-and-catalog.test.ts` (Vitest).

---

## Incident 02 – Playback Interruption / Token Replay
- **Reproduction**: Revoke a `PlaybackSession` mid-stream or replay an expired/tampered `playbackToken` against `GET /api/v1/playback/stream/:sessionId/media`.
- **Logs Observed**: `403 PLAYBACK_TOKEN_REVOKED` or `401 INVALID_PLAYBACK_TOKEN` with `requestId` correlation.
- **Root Cause**: Stale client token reused after session termination or device revocation.
- **Fix & Prevention**: Dual-layer check (Redis revocation key + PostgreSQL `playback_tokens.revokedAt` & `playback_sessions.status`) plus frontend `VideoPlayer` automatic re-authorization button.
- **Regression Test**: `Scenario 2b` in `apps/backend/tests/security-and-failures.test.ts`.

---

## Incident 03 – Entitlement Mismatch / Expired Subscriber Link Reuse
- **Reproduction**: Active Pro subscriber obtains signed `streamUrl`, subscription expires (`EXPIRED` / past `currentPeriodEnd`), and client attempts to stream using the old `streamUrl`.
- **Logs Observed**: `PlaybackError` (`SUBSCRIPTION_EXPIRED`) + `EntitlementEvent` (`DENIED`) + `403 SUBSCRIPTION_EXPIRED`.
- **Root Cause**: Relying solely on token `exp` at mint time would allow a previously issued URL to stream until expiry even after cancellation/expiration.
- **Fix & Prevention**: `verifyAndResolveStreamTarget()` re-runs `evaluateContentEntitlement()` directly at the media streaming gateway boundary and immediately revokes the session if expired.
- **Regression Test**: `Scenario 1 & 2` in `apps/backend/tests/security-and-failures.test.ts`.

---

## Incident 04 – High CDN / API Latency Degradation
- **Reproduction**: Uncached catalog/recommendation requests under load or slow FastAPI recommendation calls.
- **Root Cause**: Repeated heavy catalog queries and blocking external recommendation calls without timeout bounds.
- **Fix & Prevention**:
  - Redis TTL caching (`catalog:featured` 60s) with automatic invalidation on catalog writes.
  - Strict `AbortController` timeouts (`4000ms`) in `MediaServiceClient.rankRecommendations` with automatic Express popularity fallback so catalog discovery never hangs.
- **Verification**: `infrastructure/scripts/incidents/simulate_incidents.py` benchmarks recommendation latency (<20ms local).

---

## Incident 05 – Media Storage Outage
- **Reproduction**: Trigger `storageAdapter.setOutageMode(true)` (or `SIMULATE_STORAGE_OUTAGE=true`).
- **Logs Observed**: `GET /ready` returns `503` (`checks.storage: "down"`); `GET /api/v1/playback/stream/:sessionId/media` returns `503 STORAGE_UNAVAILABLE`.
- **Root Cause**: Private object storage volume unreachable.
- **Fix & Prevention**: Explicit `503 STORAGE_UNAVAILABLE` error envelope + `/ready` probe degradation so load balancers drain unhealthy instances immediately without exposing stack traces.
- **Regression Test**: `Scenario 9 & 10` in `apps/backend/tests/security-and-failures.test.ts`.
