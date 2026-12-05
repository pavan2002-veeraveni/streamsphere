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

  public async exists(objectKey: string): Promise<boolean> {
    this.assertAvailable();
    const target = this.resolveKey(objectKey);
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
