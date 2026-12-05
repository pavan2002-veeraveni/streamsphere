import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface SignedPlaybackPayload {
  jti: string;
  sessionId: string;
  userId: string;
  contentId: string;
  mediaAssetId: string;
  deviceId: string;
}

export class CdnSignerAdapter {
  /**
   * Signs a short-lived playback token bound to session, user, content, and device.
   */
  public signPlaybackToken(
    payload: SignedPlaybackPayload,
    ttlSeconds = env.PLAYBACK_TOKEN_TTL_SECONDS,
  ): { token: string; tokenHash: string; expiresAt: Date } {
    const token = jwt.sign(payload, env.PLAYBACK_SIGNING_SECRET, {
      algorithm: 'HS256',
      expiresIn: ttlSeconds,
      issuer: 'streamsphere-playback-gateway',
    });
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    return { token, tokenHash, expiresAt };
  }

  public verifyPlaybackToken(token: string): SignedPlaybackPayload & { exp: number; iat: number } {
    return jwt.verify(token, env.PLAYBACK_SIGNING_SECRET, {
      algorithms: ['HS256'],
      issuer: 'streamsphere-playback-gateway',
    }) as SignedPlaybackPayload & { exp: number; iat: number };
  }

  public buildGatewayStreamUrl(sessionId: string, token: string): string {
    return `/api/v1/playback/stream/${sessionId}/media?token=${encodeURIComponent(token)}`;
  }

  public buildGatewayManifestUrl(sessionId: string, token: string): string {
    return `/api/v1/playback/stream/${sessionId}/manifest.m3u8?token=${encodeURIComponent(token)}`;
  }
}

export const cdnSigner = new CdnSignerAdapter();
