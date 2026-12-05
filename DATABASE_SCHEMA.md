# StreamSphere Database Schema Design

## 1. Overview

StreamSphere uses **PostgreSQL** as the authoritative relational database, managed through **Prisma ORM** (`apps/backend/prisma/schema.prisma`). All primary keys use UUIDs (`@default(uuid())`), sensitive entities use soft deletion (`deletedAt`), and audit/event tables are append-only.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : granted_to
    users ||--o{ refresh_tokens : owns
    users ||--o{ user_devices : registers
    users ||--o{ login_sessions : creates

    users ||--o{ contents : authors
    contents ||--o{ content_categories : belongs_to
    categories ||--o{ content_categories : groups
    contents ||--o{ content_genres : tagged_with
    genres ||--o{ content_genres : classifies
    contents ||--o| content_metadata : has
    contents ||--o{ content_cast : features
    contents ||--o{ content_tags : labeled

    contents ||--o{ media_assets : backed_by
    media_assets ||--o{ media_renditions : produces
    media_assets ||--o{ media_thumbnails : generates
    media_assets ||--o{ upload_sessions : uploaded_via
    media_assets ||--o{ processing_jobs : processed_by
    processing_jobs ||--o{ processing_logs : emits
    processing_jobs ||--o{ job_failures : records
    media_assets ||--o{ storage_objects : stored_as

    subscription_plans ||--o{ subscriptions : defines
    users ||--o{ subscriptions : subscribes
    subscriptions ||--o{ subscription_transactions : billed_via
    subscription_plans ||--o{ entitlement_rules : enforces
    contents ||--o{ entitlement_rules : requires
    users ||--o{ entitlement_events : audited_in

    users ||--o{ playback_sessions : initiates
    contents ||--o{ playback_sessions : streams
    user_devices ||--o{ playback_sessions : plays_on
    playback_sessions ||--o{ playback_tokens : issues
    users ||--o{ watch_progress : tracks
    users ||--o{ watch_history : logs
    users ||--o{ viewing_events : generates
    playback_sessions ||--o{ playback_errors : encounters

    users ||--o{ playlists : owns
    playlists ||--o{ playlist_items : contains
    contents ||--o{ playlist_items : referenced_in

    users ||--o{ notifications : receives
    users ||--o{ audit_logs : performs
```

---

## 3. Tables & Columns Summary

### 3.1 User & Authentication
- **`users`**: `id` (PK), `email` (UNIQUE), `passwordHash`, `fullName`, `avatarUrl`, `status` (`ACTIVE`, `SUSPENDED`, `DELETED`), `emailVerified`, `deletedAt`, `createdAt`, `updatedAt`.
- **`roles`**: `id` (PK), `name` (UNIQUE: `VIEWER`, `CONTENT_EDITOR`, `MEDIA_OPS`, `SUBSCRIPTION_SUPPORT`, `ADMIN`), `description`, `createdAt`.
- **`permissions`**: `id` (PK), `code` (UNIQUE), `description`, `createdAt`.
- **`user_roles`**: `id` (PK), `userId` (FK -> `users`), `roleId` (FK -> `roles`), `assignedAt`. Unique `(userId, roleId)`.
- **`role_permissions`**: `id` (PK), `roleId` (FK -> `roles`), `permissionId` (FK -> `permissions`). Unique `(roleId, permissionId)`.
- **`refresh_tokens`**: `id` (PK), `userId` (FK), `tokenHash` (UNIQUE), `familyId` (INDEX), `deviceId`, `expiresAt`, `revokedAt`, `replacedByTokenId`, `createdAt`.
- **`user_devices`**: `id` (PK), `userId` (FK), `deviceFingerprint`, `deviceName`, `deviceType`, `userAgent`, `lastSeenAt`, `isRevoked`, `createdAt`. Unique `(userId, deviceFingerprint)`.
- **`login_sessions`**: `id` (PK), `userId` (FK), `deviceId` (FK nullable), `ipAddress`, `userAgent`, `expiresAt`, `revokedAt`, `createdAt`.

### 3.2 Content Catalog
- **`contents`**: `id` (PK), `slug` (UNIQUE), `title`, `description`, `synopsis`, `releaseYear`, `durationSeconds`, `language`, `ageRating`, `contentType` (`MOVIE`, `SERIES`, `EPISODE`, `DOCUMENTARY`, `TRAILER`), `thumbnailUrl`, `posterUrl`, `publicationStatus` (`DRAFT`, `IN_REVIEW`, `PUBLISHED`, `ARCHIVED`), `visibility` (`PUBLIC`, `SUBSCRIBER_ONLY`, `PRIVATE`), `requiredTier` (`FREE`, `BASIC`, `PRO`), `isFeatured`, `popularityScore`, `createdById` (FK -> `users`), `publishedAt`, `deletedAt`, `createdAt`, `updatedAt`.
- **`categories`**: `id` (PK), `name` (UNIQUE), `slug` (UNIQUE), `description`, `sortOrder`, `createdAt`, `updatedAt`.
- **`content_categories`**: `contentId` (FK), `categoryId` (FK). Composite PK `(contentId, categoryId)`.
- **`genres`**: `id` (PK), `name` (UNIQUE), `slug` (UNIQUE).
- **`content_genres`**: `contentId` (FK), `genreId` (FK). Composite PK `(contentId, genreId)`.
- **`content_metadata`**: `id` (PK), `contentId` (FK UNIQUE), `director`, `studio`, `country`, `imdbRating`, `subtitlesAvailable` (JSONB), `audioTracks` (JSONB), `extra` (JSONB).
- **`content_cast`**: `id` (PK), `contentId` (FK), `personName`, `roleName`, `billingOrder`.
- **`content_tags`**: `id` (PK), `contentId` (FK), `tag`. Unique `(contentId, tag)`.

### 3.3 Media Management
- **`media_assets`**: `id` (PK), `contentId` (FK nullable), `uploadedById` (FK), `originalFilename`, `mimeType`, `fileSizeBytes`, `storageKey` (UNIQUE), `checksumSha256`, `durationSeconds`, `width`, `height`, `codec`, `status` (`PENDING`, `UPLOADING`, `UPLOADED`, `QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`, `CANCELLED`), `deletedAt`, `createdAt`, `updatedAt`.
- **`media_renditions`**: `id` (PK), `mediaAssetId` (FK), `qualityLabel` (`360p`, `720p`, `1080p`, `SOURCE`), `format` (`MP4`, `HLS`), `bitrateKbps`, `width`, `height`, `storageKey`, `status`, `createdAt`.
- **`upload_sessions`**: `id` (PK), `mediaAssetId` (FK), `userId` (FK), `expectedSizeBytes`, `receivedBytes`, `mimeType`, `status`, `expiresAt`, `completedAt`, `createdAt`.
- **`processing_jobs`**: `id` (PK), `mediaAssetId` (FK), `idempotencyKey` (UNIQUE), `bullmqJobId`, `jobType`, `status`, `attempts`, `maxAttempts`, `startedAt`, `completedAt`, `errorMessage`, `createdAt`, `updatedAt`.
- **`processing_logs`**: `id` (PK), `processingJobId` (FK), `level` (`INFO`, `WARN`, `ERROR`), `message`, `context` (JSONB), `createdAt`.
- **`media_thumbnails`**: `id` (PK), `mediaAssetId` (FK), `storageKey`, `width`, `height`, `timestampSeconds`, `isPrimary`, `createdAt`.
- **`storage_objects`**: `id` (PK), `mediaAssetId` (FK nullable), `bucket`, `objectKey` (UNIQUE), `contentType`, `sizeBytes`, `etag`, `isPrivate`, `createdAt`.

### 3.4 Subscription & Entitlements
- **`subscription_plans`**: `id` (PK), `code` (UNIQUE: `FREE`, `BASIC_MONTHLY`, `PRO_MONTHLY`, `PRO_ANNUAL`), `name`, `description`, `tier` (`FREE`, `BASIC`, `PRO`), `billingInterval` (`FREE`, `MONTHLY`, `ANNUAL`), `priceCents`, `currency`, `maxConcurrentStreams`, `maxVideoQuality`, `trialDays`, `isActive`, `createdAt`, `updatedAt`.
- **`subscriptions`**: `id` (PK), `userId` (FK), `planId` (FK), `status` (`TRIALING`, `ACTIVE`, `PAST_DUE`, `CANCELLED`, `EXPIRED`), `currentPeriodStart`, `currentPeriodEnd`, `cancelAtPeriodEnd`, `cancelledAt`, `expiredAt`, `providerSubscriptionId`, `version` (optimistic concurrency), `createdAt`, `updatedAt`.
- **`subscription_transactions`**: `id` (PK), `subscriptionId` (FK), `userId` (FK), `amountCents`, `currency`, `status` (`PENDING`, `SUCCEEDED`, `FAILED`, `REFUNDED`), `provider`, `providerTxId` (UNIQUE), `idempotencyKey` (UNIQUE), `failureReason`, `createdAt`.
- **`payment_webhooks`**: `id` (PK), `provider`, `eventId` (UNIQUE), `eventType`, `signatureValid`, `payload` (JSONB), `processedAt`, `status`, `createdAt`.
- **`entitlement_rules`**: `id` (PK), `contentId` (FK nullable), `planId` (FK nullable), `requiredTier`, `allowTrial`, `isActive`, `createdAt`.
- **`entitlement_events`**: `id` (PK), `userId` (FK), `contentId` (FK nullable), `playbackSessionId` (nullable), `decision` (`GRANTED`, `DENIED`), `reasonCode`, `metadata` (JSONB), `createdAt`.

### 3.5 Playback & Viewing
- **`playback_sessions`**: `id` (PK), `userId` (FK), `contentId` (FK), `mediaAssetId` (FK), `deviceId` (FK), `status` (`ACTIVE`, `EXPIRED`, `REVOKED`, `ENDED`), `ipAddress`, `lastHeartbeatAt`, `expiresAt`, `revokedAt`, `revokeReason`, `createdAt`.
- **`playback_tokens`**: `id` (PK), `playbackSessionId` (FK), `jti` (UNIQUE), `tokenHash`, `expiresAt`, `revokedAt`, `lastUsedAt`, `createdAt`.
- **`watch_progress`**: `id` (PK), `userId` (FK), `contentId` (FK), `positionSeconds`, `durationSeconds`, `completionRatio`, `completed`, `lastWatchedAt`, `updatedAt`. Unique `(userId, contentId)`.
- **`watch_history`**: `id` (PK), `userId` (FK), `contentId` (FK), `playbackSessionId`, `watchedSeconds`, `watchedAt`.
- **`viewing_events`**: `id` (PK), `userId` (FK nullable), `contentId` (FK), `eventType` (`PLAY_START`, `HEARTBEAT`, `PAUSE`, `SEEK`, `COMPLETE`, `ERROR`), `positionSeconds`, `metadata` (JSONB), `createdAt`.
- **`playback_errors`**: `id` (PK), `playbackSessionId` (FK nullable), `userId` (FK nullable), `contentId` (FK nullable), `errorCode`, `errorMessage`, `context` (JSONB), `createdAt`.

### 3.6 Playlists
- **`playlists`**: `id` (PK), `userId` (FK), `name`, `description`, `visibility` (`PRIVATE`, `PUBLIC`), `deletedAt`, `createdAt`, `updatedAt`.
- **`playlist_items`**: `id` (PK), `playlistId` (FK), `contentId` (FK), `sortOrder`, `addedAt`. Unique `(playlistId, contentId)`.

### 3.7 System Operations
- **`notifications`**: `id` (PK), `userId` (FK), `channel` (`EMAIL`, `IN_APP`), `type`, `title`, `body`, `status` (`PENDING`, `SENT`, `FAILED`), `readAt`, `createdAt`.
- **`audit_logs`**: `id` (PK), `actorId` (FK nullable), `action`, `resourceType`, `resourceId`, `ipAddress`, `requestId`, `details` (JSONB), `createdAt`.
- **`system_settings`**: `key` (PK), `value` (JSONB), `description`, `updatedById`, `updatedAt`.
- **`job_failures`**: `id` (PK), `processingJobId` (FK nullable), `queueName`, `jobId`, `errorName`, `errorMessage`, `stackTrace`, `attemptsMade`, `resolvedAt`, `createdAt`.
- **`webhook_events`**: `id` (PK), `source`, `externalEventId` (UNIQUE), `eventType`, `payload` (JSONB), `processed`, `error`, `createdAt`.

---

## 4. Indexing, Transactions & Migration Strategy

- **Key Indexes**:
  - `contents(publicationStatus, visibility, createdAt)` and `contents(popularityScore DESC)` for catalog pagination.
  - `playback_sessions(userId, status, expiresAt)` for fast concurrent-stream enforcement.
  - `subscriptions(userId, status, currentPeriodEnd)` for entitlement checks.
  - `watch_progress(userId, lastWatchedAt DESC)` for Continue Watching queries.
  - `processing_jobs(status, createdAt)` and `audit_logs(createdAt DESC)`.
- **Transactions**:
  - `prisma.$transaction` wraps refresh-token rotation, subscription activation + transaction recording, playback session creation + token issuance + device limit check, and playlist item reordering.
- **Concurrency**:
  - `subscriptions.version` optimistic locking prevents stale subscription state overwrites during concurrent webhooks/cancellations.
- **Migration Strategy**:
  - Version-controlled Prisma SQL migrations in `apps/backend/prisma/migrations/`, applied via `npx prisma migrate deploy` in staging/CI/Docker and `npx prisma migrate dev` locally.
