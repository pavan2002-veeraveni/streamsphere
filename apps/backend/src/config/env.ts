import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://streamsphere:streamsphere_dev_pw@localhost:5432/streamsphere?schema=public'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_access_secret_key_change_in_prod_32chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_key_change_in_prod_32chars'),
  PLAYBACK_SIGNING_SECRET: z.string().min(16).default('dev_playback_signing_secret_32chars_min'),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).default('dev_payment_webhook_secret_32chars_min'),
  INTERNAL_SERVICE_TOKEN: z.string().min(16).default('replace_with_32_plus_char_internal_service_token'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  PLAYBACK_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(120),
  PLAYBACK_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(7200),
  MEDIA_SERVICE_URL: z.string().default('http://localhost:8000'),
  STORAGE_LOCAL_ROOT: z
    .string()
    .default(
      process.env.VERCEL === '1'
        ? '/tmp/streamsphere-storage'
        : path.resolve(process.cwd(), '../../infrastructure/storage'),
    ),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(524_288_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  SIMULATE_STORAGE_OUTAGE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

export const env = envSchema.parse(process.env);
