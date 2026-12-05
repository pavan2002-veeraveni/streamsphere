import fs from 'node:fs';
import path from 'node:path';
import { vi, beforeAll } from 'vitest';

vi.mock('../src/database/prisma', async (importOriginal) => {
  if (process.env.USE_REAL_POSTGRES === 'true') {
    return await importOriginal<typeof import('../src/database/prisma')>();
  }
  const g = globalThis as { __ssMockPrisma?: any };
  if (!g.__ssMockPrisma) {
    const { createInMemoryPrisma } = await import('./helpers/mockPrisma');
    g.__ssMockPrisma = createInMemoryPrisma();
  }
  return {
    prisma: g.__ssMockPrisma,
    disconnectDatabase: async () => undefined,
  };
});

beforeAll(async () => {
  if (process.env.USE_REAL_POSTGRES !== 'true') {
    const g = globalThis as { __ssMockPrisma?: any };
    if (g.__ssMockPrisma && !g.__ssMockSeeded) {
      await g.__ssMockPrisma.seedDefaults();
      (g as any).__ssMockSeeded = true;
    }
  }
  const storageRoot = path.resolve(process.cwd(), '../../infrastructure/storage/uploads');
  fs.mkdirSync(storageRoot, { recursive: true });
  const bundled = path.resolve(process.cwd(), 'prisma/seed-assets/sample-streamsphere-1080p.mp4');
  if (fs.existsSync(bundled)) {
    fs.copyFileSync(bundled, path.join(storageRoot, 'test-stream.mp4'));
  } else {
    const ftyp = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
      0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
      0x69, 0x73, 0x6f, 0x32, 0x6d, 0x70, 0x34, 0x31,
    ]);
    const payload = Buffer.concat([ftyp, Buffer.from('\x00\x00\x04\x08mdat'), Buffer.alloc(1024, 0xaa)]);
    fs.writeFileSync(path.join(storageRoot, 'test-stream.mp4'), payload);
  }
});
