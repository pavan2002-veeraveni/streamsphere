import crypto from 'node:crypto';
import express, { Router } from 'express';
import { MediaProcessingStatus, RoleName } from '@prisma/client';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';
import { storageAdapter } from '../../integrations/storage';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { enqueueMediaJob } from '../../queues/mediaQueue';
import { processMediaJobRecord } from '../../workers/mediaWorker';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { buildPagination, sendSuccess } from '../../utils/response';
import { recordAuditLog } from '../audit/audit.service';

const router = Router();

const ALLOWED_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
]);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_BYTES },
});

const initUploadSchema = z.object({
  contentId: z.string().uuid().optional(),
  originalFilename: z.string().min(1).max(255),
  mimeType: z.string().min(3).max(120),
  expectedSizeBytes: z.coerce.number().int().positive().max(env.MAX_UPLOAD_BYTES),
});

const completeUploadSchema = z.object({
  idempotencyKey: z.string().min(6).max(128).optional(),
  simulateFailure: z.boolean().optional(),
  processSynchronously: z.boolean().optional(),
});

router.post(
  '/uploads',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  validateRequest({ body: initUploadSchema }),
  async (req, res, next) => {
    try {
      const { contentId, originalFilename, mimeType, expectedSizeBytes } = req.body;
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        throw new ValidationError(`Unsupported media MIME type: ${mimeType}`);
      }

      const safeFile = originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storageKey = `uploads/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeFile}`;

      const result = await prisma.$transaction(async (tx) => {
        const asset = await tx.mediaAsset.create({
          data: {
            contentId: contentId ?? null,
            uploadedById: req.user!.userId,
            originalFilename: safeFile,
            mimeType,
            fileSizeBytes: expectedSizeBytes,
            storageKey,
            status: MediaProcessingStatus.PENDING,
          },
        });

        const session = await tx.uploadSession.create({
          data: {
            mediaAssetId: asset.id,
            userId: req.user!.userId,
            expectedSizeBytes,
            mimeType,
            status: MediaProcessingStatus.PENDING,
            expiresAt: new Date(Date.now() + 3600_000),
          },
        });

        return { asset, session };
      });

      sendSuccess(
        res,
        {
          uploadSessionId: result.session.id,
          mediaAssetId: result.asset.id,
          storageKey,
          uploadUrl: `/api/v1/media/uploads/${result.session.id}/binary`,
          completeUrl: `/api/v1/media/uploads/${result.session.id}/complete`,
          status: result.session.status,
        },
        'Upload session initialized',
        201,
      );
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  '/uploads/:id/binary',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  uploadMiddleware.single('file'),
  express.raw({ type: '*/*', limit: '50mb' }),
  async (req, res, next) => {
    try {
      const session = await prisma.uploadSession.findUnique({
        where: { id: String(req.params.id) },
        include: { mediaAsset: true },
      });
      if (!session) throw new NotFoundError('Upload session not found');
      if (session.expiresAt < new Date()) {
        await prisma.uploadSession.update({
          where: { id: session.id },
          data: { status: MediaProcessingStatus.FAILED },
        });
        throw new AppError(410, 'UPLOAD_SESSION_EXPIRED', 'Upload session expired');
      }

      const fileBuffer: Buffer | undefined = req.file?.buffer ?? (Buffer.isBuffer(req.body) ? req.body : undefined);
      if (!fileBuffer || fileBuffer.length === 0) {
        await prisma.uploadSession.update({
          where: { id: session.id },
          data: { status: MediaProcessingStatus.FAILED },
        });
        await prisma.mediaAsset.update({
          where: { id: session.mediaAssetId },
          data: { status: MediaProcessingStatus.FAILED },
        });
        throw new ValidationError('Empty media payload rejected');
      }

      const putRes = await storageAdapter.putObject(session.mediaAsset.storageKey, fileBuffer);

      await prisma.$transaction([
        prisma.storageObject.upsert({
          where: { objectKey: putRes.objectKey },
          update: {
            sizeBytes: putRes.sizeBytes,
            etag: putRes.etag,
          },
          create: {
            mediaAssetId: session.mediaAssetId,
            bucket: putRes.bucket,
            objectKey: putRes.objectKey,
            contentType: session.mimeType,
            sizeBytes: putRes.sizeBytes,
            etag: putRes.etag,
            isPrivate: true,
          },
        }),
        prisma.uploadSession.update({
          where: { id: session.id },
          data: {
            receivedBytes: putRes.sizeBytes,
            status: MediaProcessingStatus.UPLOADED,
          },
        }),
        prisma.mediaAsset.update({
          where: { id: session.mediaAssetId },
          data: {
            fileSizeBytes: putRes.sizeBytes,
            checksumSha256: putRes.sha256,
            status: MediaProcessingStatus.UPLOADED,
          },
        }),
      ]);

      sendSuccess(res, {
        uploadSessionId: session.id,
        mediaAssetId: session.mediaAssetId,
        receivedBytes: putRes.sizeBytes,
        checksumSha256: putRes.sha256,
        status: MediaProcessingStatus.UPLOADED,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/uploads/:id',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  async (req, res, next) => {
    try {
      const session = await prisma.uploadSession.findUnique({
        where: { id: String(req.params.id) },
        include: { mediaAsset: true },
      });
      if (!session) throw new NotFoundError('Upload session not found');
      sendSuccess(res, session);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/uploads/:id/complete',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  validateRequest({ body: completeUploadSchema }),
  async (req, res, next) => {
    try {
      const session = await prisma.uploadSession.findUnique({
        where: { id: String(req.params.id) },
        include: { mediaAsset: { include: { content: true } } },
      });
      if (!session) throw new NotFoundError('Upload session not found');

      const idempotencyKey = req.body.idempotencyKey || `upload-${session.id}`;
      const existingJob = await prisma.processingJob.findUnique({
        where: { idempotencyKey },
      });
      if (existingJob) {
        sendSuccess(
          res,
          { processingJob: existingJob, duplicatePrevented: true },
          'Processing job already exists for idempotency key',
          200,
        );
        return;
      }

      const existsInStorage = await storageAdapter.exists(session.mediaAsset.storageKey);
      if (!existsInStorage) {
        await prisma.mediaAsset.update({
          where: { id: session.mediaAssetId },
          data: { status: MediaProcessingStatus.FAILED },
        });
        throw new AppError(400, 'UPLOAD_BINARY_MISSING', 'Media binary was not uploaded to storage');
      }

      const jobRecord = await prisma.$transaction(async (tx) => {
        await tx.uploadSession.update({
          where: { id: session.id },
          data: { status: MediaProcessingStatus.QUEUED, completedAt: new Date() },
        });
        await tx.mediaAsset.update({
          where: { id: session.mediaAssetId },
          data: { status: MediaProcessingStatus.QUEUED },
        });
        return tx.processingJob.create({
          data: {
            mediaAssetId: session.mediaAssetId,
            idempotencyKey,
            status: MediaProcessingStatus.QUEUED,
          },
        });
      });

      const payload = {
        processingJobId: jobRecord.id,
        mediaAssetId: session.mediaAssetId,
        storageKey: session.mediaAsset.storageKey,
        mimeType: session.mediaAsset.mimeType,
        originalFilename: session.mediaAsset.originalFilename,
        title: session.mediaAsset.content?.title,
        simulateFailure: req.body.simulateFailure,
      };

      const enqueueRes = await enqueueMediaJob(payload, idempotencyKey);
      await prisma.processingJob.update({
        where: { id: jobRecord.id },
        data: { bullmqJobId: enqueueRes.bullmqJobId },
      });

      if (req.body.processSynchronously && !enqueueRes.queued) {
        await processMediaJobRecord(payload).catch(() => undefined);
      }

      const finalJob = await prisma.processingJob.findUnique({
        where: { id: jobRecord.id },
        include: { logs: true },
      });

      await recordAuditLog({
        actorId: req.user!.userId,
        action: 'MEDIA_PROCESSING_QUEUED',
        resourceType: 'ProcessingJob',
        resourceId: jobRecord.id,
        requestId: req.requestId,
      });

      sendSuccess(res, { processingJob: finalJob, queuedInRedis: enqueueRes.queued }, 'Upload completed and processing queued', 202);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/assets',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      const where = { deletedAt: null };
      const [assets, total] = await Promise.all([
        prisma.mediaAsset.findMany({
          where,
          include: {
            content: { select: { id: true, title: true, slug: true } },
            renditions: true,
            thumbnails: true,
            processingJobs: { orderBy: { createdAt: 'desc' }, take: 3 },
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.mediaAsset.count({ where }),
      ]);
      sendSuccess(res, assets, 'Media assets retrieved', 200, buildPagination(page, limit, total));
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/assets/:id',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  async (req, res, next) => {
    try {
      const asset = await prisma.mediaAsset.findUnique({
        where: { id: String(req.params.id) },
        include: {
          content: true,
          renditions: true,
          thumbnails: true,
          storageObjects: true,
          uploadSessions: true,
          processingJobs: { include: { logs: true, failures: true }, orderBy: { createdAt: 'desc' } },
        },
      });
      if (!asset || asset.deletedAt) throw new NotFoundError('Media asset not found');
      sendSuccess(res, asset);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/processing/:id',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.ADMIN),
  async (req, res, next) => {
    try {
      const job = await prisma.processingJob.findUnique({
        where: { id: String(req.params.id) },
        include: {
          mediaAsset: true,
          logs: { orderBy: { createdAt: 'asc' } },
          failures: { orderBy: { createdAt: 'desc' } },
        },
      });
      if (!job) throw new NotFoundError('Processing job not found');
      sendSuccess(res, job);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/processing/:id/retry',
  authenticate,
  requireRoles(RoleName.MEDIA_OPS, RoleName.ADMIN),
  async (req, res, next) => {
    try {
      const job = await prisma.processingJob.findUnique({
        where: { id: String(req.params.id) },
        include: { mediaAsset: { include: { content: true } } },
      });
      if (!job) throw new NotFoundError('Processing job not found');
      if (job.status === MediaProcessingStatus.PROCESSING) {
        throw new ConflictError('Job is currently processing');
      }

      await prisma.$transaction([
        prisma.processingJob.update({
          where: { id: job.id },
          data: { status: MediaProcessingStatus.QUEUED, errorMessage: null },
        }),
        prisma.mediaAsset.update({
          where: { id: job.mediaAssetId },
          data: { status: MediaProcessingStatus.QUEUED },
        }),
        prisma.processingLog.create({
          data: {
            processingJobId: job.id,
            level: 'INFO',
            message: `Manual retry requested by user ${req.user!.email}`,
          },
        }),
      ]);

      const retryKey = `${job.idempotencyKey}-retry-${Date.now()}`;
      const enqueueRes = await enqueueMediaJob(
        {
          processingJobId: job.id,
          mediaAssetId: job.mediaAssetId,
          storageKey: job.mediaAsset.storageKey,
          mimeType: job.mediaAsset.mimeType,
          originalFilename: job.mediaAsset.originalFilename,
          title: job.mediaAsset.content?.title,
        },
        retryKey,
      );

      if (!enqueueRes.queued && req.body?.processSynchronously) {
        await processMediaJobRecord({
          processingJobId: job.id,
          mediaAssetId: job.mediaAssetId,
          storageKey: job.mediaAsset.storageKey,
          mimeType: job.mediaAsset.mimeType,
          originalFilename: job.mediaAsset.originalFilename,
          title: job.mediaAsset.content?.title,
        }).catch(() => undefined);
      }

      const updated = await prisma.processingJob.findUnique({
        where: { id: job.id },
        include: { logs: true },
      });

      await recordAuditLog({
        actorId: req.user!.userId,
        action: 'MEDIA_PROCESSING_RETRIED',
        resourceType: 'ProcessingJob',
        resourceId: job.id,
        requestId: req.requestId,
      });

      sendSuccess(res, updated, 'Processing job queued for retry');
    } catch (err) {
      next(err);
    }
  },
);

export default router;
