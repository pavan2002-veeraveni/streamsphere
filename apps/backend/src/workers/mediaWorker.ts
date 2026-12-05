import { MediaProcessingStatus, Prisma } from '@prisma/client';
import { Job, Worker } from 'bullmq';
import { prisma } from '../database/prisma';
import { logger } from '../config/logger';
import { mediaServiceClient } from '../integrations/mediaServiceClient';
import { getRedisConnection } from '../integrations/redis';
import { MEDIA_QUEUE_NAME, MediaProcessingJobPayload } from '../queues/mediaQueue';

export async function processMediaJobRecord(payload: MediaProcessingJobPayload): Promise<void> {
  const jobRecord = await prisma.processingJob.findUnique({
    where: { id: payload.processingJobId },
  });
  if (!jobRecord) {
    throw new Error(`ProcessingJob ${payload.processingJobId} not found`);
  }
  if (jobRecord.status === MediaProcessingStatus.COMPLETED) {
    return; // Idempotent guard
  }

  await prisma.$transaction([
    prisma.processingJob.update({
      where: { id: jobRecord.id },
      data: {
        status: MediaProcessingStatus.PROCESSING,
        startedAt: jobRecord.startedAt ?? new Date(),
        attempts: { increment: 1 },
        errorMessage: null,
      },
    }),
    prisma.mediaAsset.update({
      where: { id: payload.mediaAssetId },
      data: { status: MediaProcessingStatus.PROCESSING },
    }),
    prisma.processingLog.create({
      data: {
        processingJobId: jobRecord.id,
        level: 'INFO',
        message: 'Starting media validation, metadata extraction, and thumbnail generation',
        context: { storageKey: payload.storageKey },
      },
    }),
  ]);

  try {
    const result = await mediaServiceClient.orchestrateProcessing({
      media_asset_id: payload.mediaAssetId,
      storage_key: payload.storageKey,
      mime_type: payload.mimeType,
      original_filename: payload.originalFilename,
      title: payload.title,
      simulate_failure: payload.simulateFailure,
    });

    if (result.status !== 'COMPLETED' || !result.validation.valid || !result.metadata) {
      const errMsg = result.validation.errors.join('; ') || 'Media validation failed';
      throw new Error(errMsg);
    }

    await prisma.$transaction(async (tx) => {
      await tx.mediaAsset.update({
        where: { id: payload.mediaAssetId },
        data: {
          status: MediaProcessingStatus.COMPLETED,
          checksumSha256: result.validation.checksum_sha256,
          durationSeconds: result.metadata!.duration_seconds,
          width: result.metadata!.width,
          height: result.metadata!.height,
          codec: result.metadata!.codec,
        },
      });

      for (const r of result.renditions) {
        await tx.mediaRendition.upsert({
          where: {
            mediaAssetId_qualityLabel_format: {
              mediaAssetId: payload.mediaAssetId,
              qualityLabel: r.quality_label,
              format: r.format,
            },
          },
          update: {
            bitrateKbps: r.bitrate_kbps,
            width: r.width,
            height: r.height,
            storageKey: r.storage_key,
            status: MediaProcessingStatus.COMPLETED,
          },
          create: {
            mediaAssetId: payload.mediaAssetId,
            qualityLabel: r.quality_label,
            format: r.format,
            bitrateKbps: r.bitrate_kbps,
            width: r.width,
            height: r.height,
            storageKey: r.storage_key,
            status: MediaProcessingStatus.COMPLETED,
          },
        });
      }

      for (let i = 0; i < result.thumbnails.length; i++) {
        const t = result.thumbnails[i];
        await tx.mediaThumbnail.create({
          data: {
            mediaAssetId: payload.mediaAssetId,
            storageKey: t.storage_key,
            width: t.width,
            height: t.height,
            timestampSeconds: t.timestamp_seconds,
            isPrimary: i === 0,
          },
        });
      }

      await tx.processingJob.update({
        where: { id: jobRecord.id },
        data: {
          status: MediaProcessingStatus.COMPLETED,
          completedAt: new Date(),
          errorMessage: null,
        },
      });

      await tx.processingLog.create({
        data: {
          processingJobId: jobRecord.id,
          level: 'INFO',
          message: `Completed media processing in ${result.processing_ms}ms`,
          context: result.metadata as unknown as Prisma.InputJsonValue,
        },
      });
    });
  } catch (err) {
    const error = err as Error;
    await prisma.$transaction([
      prisma.processingJob.update({
        where: { id: jobRecord.id },
        data: {
          status: MediaProcessingStatus.FAILED,
          errorMessage: error.message,
        },
      }),
      prisma.mediaAsset.update({
        where: { id: payload.mediaAssetId },
        data: { status: MediaProcessingStatus.FAILED },
      }),
      prisma.processingLog.create({
        data: {
          processingJobId: jobRecord.id,
          level: 'ERROR',
          message: error.message,
        },
      }),
      prisma.jobFailure.create({
        data: {
          processingJobId: jobRecord.id,
          queueName: MEDIA_QUEUE_NAME,
          jobId: jobRecord.bullmqJobId ?? jobRecord.id,
          errorName: error.name,
          errorMessage: error.message,
          stackTrace: error.stack,
          attemptsMade: jobRecord.attempts + 1,
        },
      }),
    ]);
    throw error;
  }
}

export function startMediaWorker(): Worker<MediaProcessingJobPayload> | null {
  const conn = getRedisConnection();
  if (!conn) {
    logger.warn('Redis connection not available; standalone BullMQ worker cannot start');
    return null;
  }

  const worker = new Worker<MediaProcessingJobPayload>(
    MEDIA_QUEUE_NAME,
    async (job: Job<MediaProcessingJobPayload>) => {
      await processMediaJobRecord(job.data);
    },
    {
      connection: conn,
      concurrency: 2,
    },
  );

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'BullMQ media job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'BullMQ media job failed');
  });

  const shutdown = async () => {
    logger.info('Shutting down BullMQ media worker gracefully...');
    await worker.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return worker;
}

if (require.main === module) {
  startMediaWorker();
}
