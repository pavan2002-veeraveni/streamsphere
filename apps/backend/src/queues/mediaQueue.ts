import { Queue } from 'bullmq';
import { getRedisConnection } from '../integrations/redis';
import { logger } from '../config/logger';

export interface MediaProcessingJobPayload {
  processingJobId: string;
  mediaAssetId: string;
  storageKey: string;
  mimeType: string;
  originalFilename: string;
  title?: string;
  simulateFailure?: boolean;
}

export const MEDIA_QUEUE_NAME = 'media-processing';

let mediaQueue: Queue<MediaProcessingJobPayload> | null = null;

export function getMediaQueue(): Queue<MediaProcessingJobPayload> | null {
  const conn = getRedisConnection();
  if (!conn) return null;
  if (!mediaQueue) {
    mediaQueue = new Queue<MediaProcessingJobPayload>(MEDIA_QUEUE_NAME, {
      connection: conn,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    });
  }
  return mediaQueue;
}

export async function enqueueMediaJob(
  payload: MediaProcessingJobPayload,
  idempotencyKey: string,
): Promise<{ queued: boolean; bullmqJobId: string }> {
  const queue = getMediaQueue();
  if (queue) {
    try {
      const job = await queue.add('process-media-asset', payload, {
        jobId: idempotencyKey,
      });
      return { queued: true, bullmqJobId: job.id ?? idempotencyKey };
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'BullMQ enqueue failed; job recorded in PostgreSQL for worker/inline execution');
    }
  }
  return { queued: false, bullmqJobId: `local-${idempotencyKey}` };
}
