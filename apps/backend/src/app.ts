import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { openApiSpec } from './config/openapi';
import { prisma } from './database/prisma';
import { isRedisReady } from './integrations/redis';
import { storageAdapter } from './integrations/storage';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestIdMiddleware } from './middleware/requestId';
import adminRoutes from './modules/admin/admin.routes';
import analyticsRoutes from './modules/analytics/analytics.routes';
import authRoutes from './modules/auth/auth.routes';
import catalogRoutes from './modules/catalog/catalog.routes';
import categoriesRoutes from './modules/categories/categories.routes';
import mediaRoutes from './modules/media/media.routes';
import playbackRoutes from './modules/playback/playback.routes';
import playlistsRoutes from './modules/playlists/playlists.routes';
import subscriptionsRoutes from './modules/subscriptions/subscriptions.routes';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowed = env.CORS_ORIGIN.split(',').map((s) => s.trim());
        if (allowed.includes(origin) || (process.env.VERCEL === '1' && origin.endsWith('.vercel.app'))) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => req.requestId,
      }),
    );
  }

  app.use(
    '/api/v1',
    rateLimit({
      windowMs: 60_000,
      max: env.RATE_LIMIT_MAX,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => env.NODE_ENV === 'test',
    }),
  );

  // Health & Readiness endpoints
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'streamsphere-backend', timestamp: new Date().toISOString() });
  });

  app.get('/ready', async (_req, res) => {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const redisOk = await isRedisReady();
    const storageOk = !storageAdapter.isOutageMode();
    const status = dbOk && storageOk ? 200 : 503;
    res.status(status).json({
      status: status === 200 ? 'ready' : 'degraded',
      checks: {
        database: dbOk ? 'up' : 'down',
        redis: redisOk ? 'up' : 'fallback',
        storage: storageOk ? 'up' : 'down',
      },
    });
  });

  // Swagger / OpenAPI
  app.get('/api/v1/docs.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // REST API v1 routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/catalog', catalogRoutes);
  app.use('/api/v1/categories', categoriesRoutes);
  app.use('/api/v1/media', mediaRoutes);
  app.use('/api/v1/playback', playbackRoutes);
  app.use('/api/v1/playlists', playlistsRoutes);
  app.use('/api/v1/subscriptions', subscriptionsRoutes);
  app.use('/api/v1/analytics', analyticsRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/support', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
