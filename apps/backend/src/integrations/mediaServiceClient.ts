import { env } from '../config/env';
import { logger } from '../config/logger';

export interface MediaProcessPayload {
  media_asset_id: string;
  storage_key: string;
  mime_type: string;
  original_filename: string;
  title?: string;
  simulate_failure?: boolean;
}

export interface MediaProcessResult {
  media_asset_id: string;
  status: 'COMPLETED' | 'FAILED';
  validation: {
    valid: boolean;
    detected_format: string;
    file_size_bytes: number;
    checksum_sha256: string;
    errors: string[];
  };
  metadata?: {
    duration_seconds: number;
    width: number;
    height: number;
    codec: string;
    bitrate_kbps: number;
    extractor: string;
  };
  thumbnails: Array<{
    storage_key: string;
    width: number;
    height: number;
    timestamp_seconds: number;
    generator: string;
    size_bytes: number;
  }>;
  renditions: Array<{
    quality_label: string;
    format: string;
    bitrate_kbps: number;
    width: number;
    height: number;
    storage_key: string;
  }>;
  processing_ms: number;
}

export class MediaServiceClient {
  private baseUrl: string;
  private token: string;

  constructor(baseUrl = env.MEDIA_SERVICE_URL, token = env.INTERNAL_SERVICE_TOKEN) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async postJson<T>(path: string, body: unknown, timeoutMs = 15000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': this.token,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Media service ${path} failed (${res.status}): ${text}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  public async orchestrateProcessing(payload: MediaProcessPayload): Promise<MediaProcessResult> {
    return this.postJson<MediaProcessResult>('/api/v1/process/orchestrate', payload, 25000);
  }

  public async rankRecommendations(payload: {
    user_id?: string;
    watch_history: Array<{
      content_id: string;
      categories: string[];
      genres: string[];
      completion_ratio: number;
      watched_seconds: number;
    }>;
    candidates: Array<{
      content_id: string;
      title: string;
      categories: string[];
      genres: string[];
      release_year: number;
      popularity_score: number;
      is_featured: boolean;
      required_tier: string;
    }>;
    limit?: number;
  }): Promise<{
    algorithm: string;
    is_cold_start: boolean;
    recommendations: Array<{
      content_id: string;
      title: string;
      score: number;
      is_cold_start: boolean;
      reasons: string[];
      score_breakdown: Record<string, number>;
    }>;
  } | null> {
    try {
      return await this.postJson('/api/v1/recommendations/rank', payload, 4000);
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'FastAPI recommendations unavailable; using Express fallback');
      return null;
    }
  }

  public async findSimilar(payload: {
    source: {
      content_id: string;
      title: string;
      categories: string[];
      genres: string[];
      release_year: number;
      popularity_score: number;
      is_featured: boolean;
      required_tier: string;
    };
    candidates: Array<{
      content_id: string;
      title: string;
      categories: string[];
      genres: string[];
      release_year: number;
      popularity_score: number;
      is_featured: boolean;
      required_tier: string;
    }>;
    limit?: number;
  }): Promise<{
    recommendations: Array<{ content_id: string; score: number; reasons: string[] }>;
  } | null> {
    try {
      return await this.postJson('/api/v1/recommendations/similar', payload, 4000);
    } catch {
      return null;
    }
  }
}

export const mediaServiceClient = new MediaServiceClient();
