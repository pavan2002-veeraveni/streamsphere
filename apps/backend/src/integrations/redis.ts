import Redis from 'ioredis';
import { env } from '../config/env';
import { logger } from '../config/logger';

class InMemoryEphemeralStore {
  private map = new Map<string, { value: string; expiresAt: number | null }>();

  async get(key: string): Promise<string | null> {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.map.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
  }

  async del(key: string): Promise<void> {
    this.map.delete(key);
  }
}

const memoryFallback = new InMemoryEphemeralStore();
let redisClient: Redis | null = null;
let redisAvailable = false;

export function getRedisConnection(): Redis | null {
  if ((env.NODE_ENV === 'test' && !process.env.USE_REAL_REDIS) || (process.env.VERCEL === '1' && !process.env.REDIS_URL)) {
    return null;
  }
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 3) return null;
        return Math.min(times * 200, 1000);
      },
    });
    redisClient.on('ready', () => {
      redisAvailable = true;
    });
    redisClient.on('error', (err) => {
      redisAvailable = false;
      logger.warn({ err: err.message }, 'Redis unavailable; using ephemeral in-memory coordination fallback');
    });
    redisClient.connect().catch(() => {
      redisAvailable = false;
    });
  }
  return redisClient;
}

export async function cacheGet(key: string): Promise<string | null> {
  const client = getRedisConnection();
  if (client && redisAvailable) {
    try {
      return await client.get(key);
    } catch {
      return memoryFallback.get(key);
    }
  }
  return memoryFallback.get(key);
}

export async function cacheSet(key: string, value: string, ttlSeconds = 60): Promise<void> {
  await memoryFallback.set(key, value, ttlSeconds);
  const client = getRedisConnection();
  if (client && redisAvailable) {
    try {
      await client.set(key, value, 'EX', ttlSeconds);
    } catch {
      // Fallback already populated
    }
  }
}

export async function cacheDel(key: string): Promise<void> {
  await memoryFallback.del(key);
  const client = getRedisConnection();
  if (client && redisAvailable) {
    try {
      await client.del(key);
    } catch {
      // ignore
    }
  }
}

export async function isRedisReady(): Promise<boolean> {
  const client = getRedisConnection();
  if (!client || !redisAvailable) return false;
  try {
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  }
}

export async function disconnectRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => undefined);
    redisClient = null;
    redisAvailable = false;
  }
}
