import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

export interface StoragePutResult {
  bucket: string;
  objectKey: string;
  sizeBytes: number;
  etag: string;
  sha256: string;
}

export class LocalStorageAdapter {
  private root: string;
  private outageSimulated: boolean;

  constructor(root = env.STORAGE_LOCAL_ROOT) {
    this.root = path.resolve(root);
    this.outageSimulated = Boolean(env.SIMULATE_STORAGE_OUTAGE);
    fs.mkdirSync(this.root, { recursive: true });
  }

  public setOutageMode(enabled: boolean): void {
    this.outageSimulated = enabled;
  }

  public isOutageMode(): boolean {
    return this.outageSimulated;
  }

  private assertAvailable(): void {
    if (this.outageSimulated) {
      throw new AppError(503, 'STORAGE_UNAVAILABLE', 'Object storage service is currently unavailable');
    }
  }

  public resolveKey(objectKey: string): string {
    const cleaned = objectKey.replace(/^[/\\]+/, '');
    const resolved = path.resolve(this.root, cleaned);
    if (!resolved.startsWith(this.root + path.sep) && resolved !== this.root) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Storage key escapes storage root');
    }
    return resolved;
  }

  public async putObject(objectKey: string, data: Buffer): Promise<StoragePutResult> {
    this.assertAvailable();
    const target = this.resolveKey(objectKey);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, data);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    return {
      bucket: 'streamsphere-private',
      objectKey,
      sizeBytes: data.length,
      etag: sha256.slice(0, 16),
      sha256,
    };
  }

  private ensureSyntheticAssetIfSeeded(objectKey: string, target: string): void {
    if (fs.existsSync(target)) return;
    if (objectKey.endsWith('.mp4') && (objectKey.startsWith('uploads/') || objectKey.includes('sample'))) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const bundledSample = path.resolve(__dirname, '../../prisma/seed-assets/sample-streamsphere-1080p.mp4');
      if (fs.existsSync(bundledSample)) {
        fs.copyFileSync(bundledSample, target);
        return;
      }
      const ftyp = Buffer.from([
        0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
        0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
        0x69, 0x73, 0x6f, 0x32, 0x6d, 0x70, 0x34, 0x31,
      ]);
      const mdatHeader = Buffer.alloc(8);
      const mdatPayload = Buffer.alloc(1024, 0xaa);
      mdatHeader.writeUInt32BE(8 + mdatPayload.length, 0);
      mdatHeader.write('mdat', 4, 'ascii');
      fs.writeFileSync(target, Buffer.concat([ftyp, mdatHeader, mdatPayload]));
    } else if (objectKey.endsWith('.svg')) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#09090b"/><stop offset="100%" stop-color="#dc2626"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="40" y="185" fill="#ffffff" font-family="sans-serif" font-size="34" font-weight="bold">STREAMSPHERE HD</text></svg>',
        'utf-8',
      );
    }
  }

  public async exists(objectKey: string): Promise<boolean> {
    this.assertAvailable();
    const target = this.resolveKey(objectKey);
    if (process.env.VERCEL === '1') {
      this.ensureSyntheticAssetIfSeeded(objectKey, target);
    }
    try {
      const stat = await fs.promises.stat(target);
      return stat.isFile();
    } catch {
      return false;
    }
  }

  public async getStats(objectKey: string): Promise<fs.Stats> {
    this.assertAvailable();
    const target = this.resolveKey(objectKey);
    try {
      return await fs.promises.stat(target);
    } catch {
      throw new AppError(404, 'MEDIA_OBJECT_NOT_FOUND', 'Stored media object could not be located');
    }
  }

  public createReadStream(objectKey: string, options?: { start?: number; end?: number }): fs.ReadStream {
    this.assertAvailable();
    const target = this.resolveKey(objectKey);
    return fs.createReadStream(target, options);
  }

  public async deleteObject(objectKey: string): Promise<void> {
    this.assertAvailable();
    const target = this.resolveKey(objectKey);
    await fs.promises.unlink(target).catch(() => undefined);
  }
}

export const storageAdapter = new LocalStorageAdapter();
