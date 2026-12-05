import { PrismaClient } from '@prisma/client';
import { logger } from '../config/logger';

export const prisma = new PrismaClient({
  log: [{ emit: 'event', level: 'error' }],
});

prisma.$on('error', (e) => {
  logger.error({ err: e.message }, 'Prisma client error');
});

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
