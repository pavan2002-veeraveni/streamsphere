const jsonBody = (schemaRef: string) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${schemaRef}` } } },
});

const okResp = (description: string, schemaRef = 'SuccessEnvelope') => ({
  '200': {
    description,
    content: { 'application/json': { schema: { $ref: `#/components/schemas/${schemaRef}` } } },
  },
  '400': { description: 'Validation error', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } },
  '401': { description: 'Unauthorized', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } },
  '403': { description: 'Forbidden / Entitlement denied', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } },
});

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'StreamSphere OTT Platform API',
    version: '1.0.0',
    description:
      'Authoritative REST API for StreamSphere OTT streaming, catalog management, playback entitlements, media upload/processing, playlists, and subscriptions.',
  },
  servers: [{ url: '/api/v1', description: 'API v1' }],
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      SuccessEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'Operation completed successfully' },
          data: { type: 'object' },
          meta: { type: 'object' },
        },
      },
      ErrorEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: 'Subscription expired' },
          error: {
            type: 'object',
            properties: { code: { type: 'string', example: 'SUBSCRIPTION_EXPIRED' }, details: { type: 'array', items: { type: 'object' } } },
          },
          requestId: { type: 'string', example: 'req-9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d' },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['email', 'password', 'fullName'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          fullName: { type: 'string' },
          deviceFingerprint: { type: 'string' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'viewer.pro@streamsphere.local' },
          password: { type: 'string', example: 'StreamSphere123!' },
          deviceFingerprint: { type: 'string' },
        },
      },
      CreateContentRequest: {
        type: 'object',
        required: ['title', 'slug', 'description', 'synopsis', 'releaseYear'],
        properties: {
          title: { type: 'string' },
          slug: { type: 'string' },
          description: { type: 'string' },
          synopsis: { type: 'string' },
          releaseYear: { type: 'integer' },
          requiredTier: { type: 'string', enum: ['FREE', 'BASIC', 'PRO'] },
        },
      },
      InitUploadRequest: {
        type: 'object',
        required: ['originalFilename', 'mimeType', 'expectedSizeBytes'],
        properties: {
          contentId: { type: 'string', format: 'uuid' },
          originalFilename: { type: 'string' },
          mimeType: { type: 'string', example: 'video/mp4' },
          expectedSizeBytes: { type: 'integer' },
        },
      },
      CreatePlaybackSessionRequest: {
        type: 'object',
        required: ['contentId'],
        properties: {
          contentId: { type: 'string', format: 'uuid' },
          deviceId: { type: 'string', format: 'uuid' },
        },
      },
      WatchProgressRequest: {
        type: 'object',
        required: ['contentId', 'positionSeconds', 'durationSeconds'],
        properties: {
          contentId: { type: 'string', format: 'uuid' },
          positionSeconds: { type: 'integer' },
          durationSeconds: { type: 'integer' },
        },
      },
      PlaylistRequest: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          visibility: { type: 'string', enum: ['PRIVATE', 'PUBLIC'] },
        },
      },
      SubscribeRequest: {
        type: 'object',
        required: ['planCode'],
        properties: {
          planCode: { type: 'string', example: 'PRO_ANNUAL' },
          idempotencyKey: { type: 'string' },
          autoConfirmSandbox: { type: 'boolean' },
        },
      },
      RefundRequest: {
        type: 'object',
        required: ['transactionId'],
        properties: {
          transactionId: { type: 'string', format: 'uuid' },
          idempotencyKey: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/auth/register': { post: { tags: ['Auth'], summary: 'Register viewer account', requestBody: jsonBody('RegisterRequest'), responses: okResp('Registered', 'SuccessEnvelope') } },
    '/auth/login': { post: { tags: ['Auth'], summary: 'Authenticate & issue JWT + httpOnly rotating refresh token', requestBody: jsonBody('LoginRequest'), responses: okResp('Authenticated') } },
    '/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotate refresh token with family reuse detection', responses: okResp('Rotated') } },
    '/auth/logout': { post: { tags: ['Auth'], security: [{ BearerAuth: [] }], summary: 'Logout and revoke token family', responses: okResp('Logged out') } },
    '/auth/me': { get: { tags: ['Auth'], security: [{ BearerAuth: [] }], summary: 'Current user profile & roles', responses: okResp('Current profile') } },
    '/catalog': {
      get: { tags: ['Catalog'], summary: 'Search and filter catalog items', responses: okResp('Paginated catalog') },
      post: { tags: ['Catalog'], security: [{ BearerAuth: [] }], summary: 'Create catalog content', requestBody: jsonBody('CreateContentRequest'), responses: okResp('Created content') },
    },
    '/catalog/featured': { get: { tags: ['Catalog'], summary: 'Get featured catalog items', responses: okResp('Featured list') } },
    '/catalog/trending': { get: { tags: ['Catalog'], summary: 'Get trending catalog items', responses: okResp('Trending list') } },
    '/catalog/recommended': { get: { tags: ['Catalog'], summary: 'Get personalized or cold-start recommendations from FastAPI', responses: okResp('Recommendations') } },
    '/catalog/{id}': {
      get: { tags: ['Catalog'], summary: 'Get content details', responses: okResp('Content details') },
      put: { tags: ['Catalog'], security: [{ BearerAuth: [] }], summary: 'Update content details', requestBody: jsonBody('CreateContentRequest'), responses: okResp('Updated content') },
      delete: { tags: ['Catalog'], security: [{ BearerAuth: [] }], summary: 'Soft delete content', responses: okResp('Deleted') },
    },
    '/catalog/{id}/publish': { post: { tags: ['Catalog'], security: [{ BearerAuth: [] }], summary: 'Publish content', responses: okResp('Published') } },
    '/categories': { get: { tags: ['Categories'], summary: 'List categories and genres', responses: okResp('Categories and genres') } },
    '/media/uploads': { post: { tags: ['Media'], security: [{ BearerAuth: [] }], summary: 'Initialize upload session', requestBody: jsonBody('InitUploadRequest'), responses: okResp('Upload session created') } },
    '/media/uploads/{id}/binary': { put: { tags: ['Media'], security: [{ BearerAuth: [] }], summary: 'Upload media binary', responses: okResp('Binary uploaded') } },
    '/media/uploads/{id}/complete': { post: { tags: ['Media'], security: [{ BearerAuth: [] }], summary: 'Complete upload & enqueue processing (idempotent)', responses: okResp('Job queued') } },
    '/media/assets': { get: { tags: ['Media'], security: [{ BearerAuth: [] }], summary: 'List media assets', responses: okResp('Media assets') } },
    '/media/processing/{id}': { get: { tags: ['Media'], security: [{ BearerAuth: [] }], summary: 'Inspect processing job', responses: okResp('Processing job') } },
    '/media/processing/{id}/retry': { post: { tags: ['Media'], security: [{ BearerAuth: [] }], summary: 'Retry failed processing job', responses: okResp('Job retried') } },
    '/playback/sessions': { post: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Authorize playback session & mint signed token', requestBody: jsonBody('CreatePlaybackSessionRequest'), responses: okResp('Session authorized') } },
    '/playback/authorize': { post: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Refresh short-lived playback token', responses: okResp('Token refreshed') } },
    '/playback/stream/{sessionId}/media': { get: { tags: ['Playback'], summary: 'Protected media streaming boundary (validates token + live subscription)', responses: okResp('Media bytes') } },
    '/playback/heartbeat': { post: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Playback heartbeat & live entitlement re-check', responses: okResp('Heartbeat acknowledged') } },
    '/playback/progress': { post: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Sync watch progress & history', requestBody: jsonBody('WatchProgressRequest'), responses: okResp('Progress saved') } },
    '/playback/sessions/{id}/revoke': { post: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Revoke playback session', responses: okResp('Session revoked') } },
    '/playback/history': { get: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Get watch history', responses: okResp('Watch history') } },
    '/playback/continue-watching': { get: { tags: ['Playback'], security: [{ BearerAuth: [] }], summary: 'Get continue watching list', responses: okResp('Continue watching list') } },
    '/playlists': {
      get: { tags: ['Playlists'], security: [{ BearerAuth: [] }], summary: 'List playlists', responses: okResp('Playlists') },
      post: { tags: ['Playlists'], security: [{ BearerAuth: [] }], summary: 'Create playlist', requestBody: jsonBody('PlaylistRequest'), responses: okResp('Playlist created') },
    },
    '/subscriptions/plans': { get: { tags: ['Subscriptions'], summary: 'List active plans', responses: okResp('Plans') } },
    '/subscriptions': { post: { tags: ['Subscriptions'], security: [{ BearerAuth: [] }], summary: 'Create subscription checkout', requestBody: jsonBody('SubscribeRequest'), responses: okResp('Subscription initiated') } },
    '/subscriptions/current': { get: { tags: ['Subscriptions'], security: [{ BearerAuth: [] }], summary: 'Current user subscription', responses: okResp('Current subscription') } },
    '/subscriptions/cancel': { post: { tags: ['Subscriptions'], security: [{ BearerAuth: [] }], summary: 'Cancel subscription', responses: okResp('Cancelled') } },
    '/subscriptions/refund': { post: { tags: ['Subscriptions'], security: [{ BearerAuth: [] }], summary: 'Idempotent refund & playback revocation (Admin/Support)', requestBody: jsonBody('RefundRequest'), responses: okResp('Refunded') } },
    '/subscriptions/webhooks/{provider}': { post: { tags: ['Subscriptions'], summary: 'Verified HMAC payment webhook receiver', responses: okResp('Webhook processed') } },
    '/analytics/overview': { get: { tags: ['Analytics'], security: [{ BearerAuth: [] }], summary: 'Platform KPI overview', responses: okResp('Overview KPIs') } },
    '/analytics/viewing': { get: { tags: ['Analytics'], security: [{ BearerAuth: [] }], summary: 'Viewing metrics + FastAPI aggregation', responses: okResp('Viewing analytics') } },
    '/admin/users': { get: { tags: ['Admin'], security: [{ BearerAuth: [] }], summary: 'List & search users', responses: okResp('Users list') } },
    '/admin/audit-logs': { get: { tags: ['Admin'], security: [{ BearerAuth: [] }], summary: 'Inspect audit logs', responses: okResp('Audit logs') } },
  },
};
