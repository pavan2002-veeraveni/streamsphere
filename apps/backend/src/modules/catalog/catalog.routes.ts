import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { ContentType, ContentVisibility, PublicationStatus, RoleName, SubscriptionTier } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';
import { mediaServiceClient } from '../../integrations/mediaServiceClient';
import { authenticate, optionalAuthenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendSuccess } from '../../utils/response';
import {
  createContent,
  getContentByIdOrSlug,
  getFeaturedCatalog,
  getRecommendedCatalog,
  getTrendingCatalog,
  listCatalog,
  publishContent,
  softDeleteContent,
  updateContent,
} from './catalog.service';

const router = Router();

const createSchema = z.object({
  title: z.string().min(2).max(200),
  slug: z.string().min(2).max(200).regex(/^[a-z0-9-]+$/),
  description: z.string().min(5).max(1000),
  synopsis: z.string().min(5).max(5000),
  releaseYear: z.coerce.number().int().min(1900).max(2100),
  durationSeconds: z.coerce.number().int().min(0).optional(),
  language: z.string().min(2).max(16).optional(),
  ageRating: z.string().max(16).optional(),
  contentType: z.nativeEnum(ContentType).optional(),
  visibility: z.nativeEnum(ContentVisibility).optional(),
  requiredTier: z.nativeEnum(SubscriptionTier).optional(),
  isFeatured: z.boolean().optional(),
  categoryIds: z.array(z.string().uuid()).optional(),
  genreIds: z.array(z.string().uuid()).optional(),
  tags: z.array(z.string().min(1).max(40)).optional(),
  director: z.string().max(120).optional(),
  studio: z.string().max(120).optional(),
  country: z.string().max(60).optional(),
});

router.get('/assets/:filename', (req, res) => {
  const safeName = path.basename(String(req.params.filename));
  const thumbPath = path.resolve(env.STORAGE_LOCAL_ROOT, 'thumbnails', safeName);
  if (!fs.existsSync(thumbPath)) {
    if (safeName.endsWith('.svg')) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.send(
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#09090b"/><stop offset="100%" stop-color="#dc2626"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="40" y="185" fill="#ffffff" font-family="sans-serif" font-size="34" font-weight="bold">STREAMSPHERE HD</text></svg>',
      );
      return;
    }
    res.status(404).json({ success: false, message: 'Poster asset not found' });
    return;
  }
  res.sendFile(thumbPath);
});

router.get('/', optionalAuthenticate, async (req, res, next) => {
  try {
    const canSeeDrafts =
      req.user?.roles.some((r) => r === RoleName.ADMIN || r === RoleName.CONTENT_EDITOR || r === RoleName.MEDIA_OPS) ??
      false;
    const includeUnpublished = canSeeDrafts && req.query.includeUnpublished === 'true';

    const { items, meta } = await listCatalog({
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      genre: typeof req.query.genre === 'string' ? req.query.genre : undefined,
      language: typeof req.query.language === 'string' ? req.query.language : undefined,
      type: typeof req.query.type === 'string' ? (req.query.type as ContentType) : undefined,
      tier: typeof req.query.tier === 'string' ? (req.query.tier as SubscriptionTier) : undefined,
      status: typeof req.query.status === 'string' ? (req.query.status as PublicationStatus) : undefined,
      includeUnpublished,
      sort: req.query.sort === 'popular' || req.query.sort === 'title' ? req.query.sort : 'newest',
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
    });
    sendSuccess(res, items, 'Catalog retrieved', 200, meta);
  } catch (err) {
    next(err);
  }
});

router.get('/featured', async (_req, res, next) => {
  try {
    const items = await getFeaturedCatalog();
    sendSuccess(res, items, 'Featured catalog retrieved');
  } catch (err) {
    next(err);
  }
});

router.get('/trending', async (_req, res, next) => {
  try {
    const items = await getTrendingCatalog();
    sendSuccess(res, items, 'Trending catalog retrieved');
  } catch (err) {
    next(err);
  }
});

router.get('/recommended', optionalAuthenticate, async (req, res, next) => {
  try {
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 10));
    const result = await getRecommendedCatalog(req.user?.userId, limit);
    sendSuccess(res, result, 'Recommendations retrieved');
  } catch (err) {
    next(err);
  }
});

router.get('/:id/similar', async (req, res, next) => {
  try {
    const source = await getContentByIdOrSlug(String(req.params.id), false);
    const others = await prisma.content.findMany({
      where: {
        deletedAt: null,
        publicationStatus: PublicationStatus.PUBLISHED,
        id: { not: source.id },
      },
      include: {
        categories: { include: { category: true } },
        genres: { include: { genre: true } },
        mediaAssets: { where: { deletedAt: null }, include: { thumbnails: true } },
      },
      take: 25,
    });

    const similar = await mediaServiceClient.findSimilar({
      source: {
        content_id: source.id,
        title: source.title,
        categories: source.categories.map((c) => c.category.slug),
        genres: source.genres.map((g) => g.genre.slug),
        release_year: source.releaseYear,
        popularity_score: source.popularityScore,
        is_featured: source.isFeatured,
        required_tier: source.requiredTier,
      },
      candidates: others.map((o) => ({
        content_id: o.id,
        title: o.title,
        categories: o.categories.map((c) => c.category.slug),
        genres: o.genres.map((g) => g.genre.slug),
        release_year: o.releaseYear,
        popularity_score: o.popularityScore,
        is_featured: o.isFeatured,
        required_tier: o.requiredTier,
      })),
      limit: 6,
    });

    const byId = new Map(others.map((o) => [o.id, o]));
    const items = similar
      ? similar.recommendations.map((r) => ({ ...byId.get(r.content_id), reasons: r.reasons, score: r.score })).filter(Boolean)
      : others.slice(0, 6);

    sendSuccess(res, items, 'Similar content retrieved');
  } catch (err) {
    next(err);
  }
});

router.get('/:id', optionalAuthenticate, async (req, res, next) => {
  try {
    const allowUnpublished =
      req.user?.roles.some((r) => r === RoleName.ADMIN || r === RoleName.CONTENT_EDITOR || r === RoleName.MEDIA_OPS) ??
      false;
    const item = await getContentByIdOrSlug(String(req.params.id), allowUnpublished);
    sendSuccess(res, item, 'Content retrieved');
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRoles(RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  validateRequest({ body: createSchema }),
  async (req, res, next) => {
    try {
      const created = await createContent(req.user!.userId, req.body, req.requestId);
      sendSuccess(res, created, 'Content created', 201);
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  '/:id',
  authenticate,
  requireRoles(RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  validateRequest({ body: createSchema.partial() }),
  async (req, res, next) => {
    try {
      const updated = await updateContent(String(req.params.id), req.user!.userId, req.body, req.requestId);
      sendSuccess(res, updated, 'Content updated');
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/submit-review',
  authenticate,
  requireRoles(RoleName.CONTENT_EDITOR, RoleName.ADMIN),
  async (req, res, next) => {
    try {
      const updated = await updateContent(
        String(req.params.id),
        req.user!.userId,
        { publicationStatus: PublicationStatus.IN_REVIEW },
        req.requestId,
      );
      sendSuccess(res, updated, 'Content submitted for review');
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/publish',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.CONTENT_EDITOR),
  async (req, res, next) => {
    try {
      const updated = await publishContent(String(req.params.id), req.user!.userId, req.user!.roles, req.requestId);
      sendSuccess(res, updated, 'Content published');
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:id',
  authenticate,
  requireRoles(RoleName.ADMIN),
  async (req, res, next) => {
    try {
      await softDeleteContent(String(req.params.id), req.user!.userId, req.requestId);
      sendSuccess(res, { deleted: true }, 'Content deleted');
    } catch (err) {
      next(err);
    }
  },
);

export default router;
