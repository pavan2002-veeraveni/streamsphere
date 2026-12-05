import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { describe, expect, it, afterAll } from 'vitest';

function resolveRealPostgresUrl(): string | null {
  if (process.env.USE_REAL_POSTGRES === 'true') {
    return process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || null;
  }
  const envLocal = path.resolve(process.cwd(), '../../.env.local');
  if (fs.existsSync(envLocal)) {
    const lines = fs.readFileSync(envLocal, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      if (line.startsWith('DATABASE_URL_UNPOOLED=')) {
        return line.split('=', 2)[1].trim().replace(/^["']|["']$/g, '');
      }
    }
  }
  return null;
}

const pgUrl = resolveRealPostgresUrl();
const describeIfPg = pgUrl ? describe : describe.skip;

describeIfPg('Real PostgreSQL Constraints, Transactions & Persistence', () => {
  const realPrisma = new PrismaClient({ datasources: { db: { url: pgUrl! } } });

  afterAll(async () => {
    await realPrisma.$disconnect();
  });

  it('enforces unique constraints, foreign keys, and atomic transaction rollbacks in PostgreSQL', async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const email = `pg.test.${suffix}@streamsphere.local`;

    const user = await realPrisma.user.create({
      data: {
        email,
        passwordHash: 'hash_placeholder',
        fullName: 'PG Constraint Tester',
      },
    });

    try {
      // Unique constraint check (23505 / P2002)
      await expect(
        realPrisma.user.create({
          data: { email, passwordHash: 'hash2', fullName: 'Duplicate' },
        }),
      ).rejects.toThrow();

      // Foreign key constraint check (23503 / P2003)
      await expect(
        realPrisma.playlist.create({
          data: { userId: '00000000-0000-0000-0000-000000000000', name: 'Orphan' },
        }),
      ).rejects.toThrow();

      // Atomic transaction rollback leaves zero partial playlist records
      const rolledBackName = `Rollback-${suffix}`;
      await expect(
        realPrisma.$transaction(async (tx) => {
          await tx.playlist.create({ data: { userId: user.id, name: rolledBackName } });
          throw new Error('FORCE_ROLLBACK');
        }),
      ).rejects.toThrow('FORCE_ROLLBACK');

      const foundAfterRollback = await realPrisma.playlist.findFirst({ where: { name: rolledBackName } });
      expect(foundAfterRollback).toBeNull();
    } finally {
      await realPrisma.user.delete({ where: { id: user.id } });
    }
  });
});
