import pino from 'pino';
import { env } from './env';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body.password',
      'req.body.refreshToken',
      'password',
      'refreshToken',
      'playbackToken',
    ],
    censor: '[REDACTED]',
  },
  base: { service: 'streamsphere-backend', env: env.NODE_ENV },
});
