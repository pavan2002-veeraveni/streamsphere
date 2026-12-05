import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { disconnectDatabase } from './database/prisma';
import { disconnectRedis } from './integrations/redis';

const app = createApp();

const server = app.listen(env.BACKEND_PORT, () => {
  logger.info({ port: env.BACKEND_PORT }, 'StreamSphere Express Backend listening');
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down StreamSphere backend gracefully');
  server.close(async () => {
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
