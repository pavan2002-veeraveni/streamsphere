export type RoleName = 'VIEWER' | 'CONTENT_EDITOR' | 'MEDIA_OPS' | 'SUBSCRIPTION_SUPPORT' | 'ADMIN';

export type SubscriptionTier = 'FREE' | 'BASIC' | 'PRO';

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description: string;
  tier: SubscriptionTier;
  billingInterval: 'FREE' | 'MONTHLY' | 'ANNUAL';
  priceCents: number;
  currency: string;
  maxConcurrentStreams: number;
  maxVideoQuality: string;
  trialDays: number;
}

export interface Subscription {
  id: string;
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  plan: SubscriptionPlan;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  roles: RoleName[];
  permissions: string[];
  subscription?: Subscription | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
}

export interface Genre {
  id: string;
  name: string;
  slug: string;
}

export interface ContentItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  synopsis: string;
  releaseYear: number;
  durationSeconds: number;
  language: string;
  ageRating: string;
  contentType: 'MOVIE' | 'SERIES' | 'EPISODE' | 'DOCUMENTARY' | 'TRAILER';
  thumbnailUrl?: string | null;
  posterUrl?: string | null;
  publicationStatus: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'ARCHIVED';
  visibility: 'PUBLIC' | 'SUBSCRIBER_ONLY' | 'PRIVATE';
  requiredTier: SubscriptionTier;
  isFeatured: boolean;
  popularityScore: number;
  categories?: Array<{ category: Category }>;
  genres?: Array<{ genre: Genre }>;
  metadata?: {
    director?: string | null;
    studio?: string | null;
    country?: string | null;
    imdbRating?: number | null;
    subtitlesAvailable?: string[] | null;
  } | null;
  cast?: Array<{ id: string; personName: string; roleName: string }>;
  mediaAssets?: Array<{
    id: string;
    status: string;
    durationSeconds?: number | null;
    width?: number | null;
    height?: number | null;
    renditions?: Array<{ qualityLabel: string; format: string; bitrateKbps: number }>;
  }>;
}

export interface PlaybackSessionResponse {
  sessionId: string;
  contentId: string;
  deviceId: string;
  playbackToken: string;
  tokenExpiresAt: string;
  sessionExpiresAt: string;
  streamUrl: string;
  manifestUrl: string;
  maxVideoQuality: string;
  renditions: Array<{ qualityLabel: string; format: string; bitrateKbps: number }>;
  resumePositionSeconds: number;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string | null;
  visibility: 'PRIVATE' | 'PUBLIC';
  items: Array<{
    id: string;
    contentId: string;
    sortOrder: number;
    content: ContentItem;
  }>;
}
