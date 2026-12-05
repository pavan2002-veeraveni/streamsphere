import { ContentType, ContentVisibility, Prisma, PublicationStatus, RoleName, SubscriptionTier } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { cacheGet, cacheSet, cacheDel } from '../../integrations/redis';
import { mediaServiceClient } from '../../integrations/mediaServiceClient';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { buildPagination } from '../../utils/response';
import { recordAuditLog } from '../audit/audit.service';

export const catalogInclude = {
  categories: { include: { category: true } },
  genres: { include: { genre: true } },
  metadata: true,
  cast: { orderBy: { billingOrder: 'asc' as const } },
  tags: true,
  mediaAssets: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' as const },
    include: { renditions: true, thumbnails: true },
  },
};

export async function listCatalog(query: {
  q?: string;
  category?: string;
  genre?: string;
  language?: string;
  type?: ContentType;
  tier?: SubscriptionTier;
  status?: PublicationStatus;
  includeUnpublished?: boolean;
  sort?: 'newest' | 'popular' | 'title';
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(50, Math.max(1, query.limit ?? 20));
  const where: Prisma.ContentWhereInput = {
    deletedAt: null,
    ...(query.includeUnpublished
      ? query.status
        ? { publicationStatus: query.status }
        : {}
      : { publicationStatus: PublicationStatus.PUBLISHED, visibility: { not: ContentVisibility.PRIVATE } }),
    ...(query.q
      ? {
          OR: [
            { title: { contains: query.q, mode: 'insensitive' } },
            { description: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(query.language ? { language: query.language } : {}),
    ...(query.type ? { contentType: query.type } : {}),
    ...(query.tier ? { requiredTier: query.tier } : {}),
    ...(query.category ? { categories: { some: { category: { slug: query.category } } } } : {}),
    ...(query.genre ? { genres: { some: { genre: { slug: query.genre } } } } : {}),
  };

  const orderBy: Prisma.ContentOrderByWithRelationInput =
    query.sort === 'popular'
      ? { popularityScore: 'desc' }
      : query.sort === 'title'
        ? { title: 'asc' }
        : { createdAt: 'desc' };

  const [items, total] = await Promise.all([
    prisma.content.findMany({
      where,
      include: catalogInclude,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.content.count({ where }),
  ]);

  return { items, meta: buildPagination(page, limit, total) };
}

export async function getFeaturedCatalog() {
  const cacheKey = 'catalog:featured';
  const cached = await cacheGet(cacheKey);
  if (cached) {
    return JSON.parse(cached);
  }
  const items = await prisma.content.findMany({
    where: {
      deletedAt: null,
      publicationStatus: PublicationStatus.PUBLISHED,
      isFeatured: true,
    },
    include: catalogInclude,
    orderBy: { popularityScore: 'desc' },
    take: 8,
  });
  await cacheSet(cacheKey, JSON.stringify(items), 60);
  return items;
}

export async function getTrendingCatalog() {
  return prisma.content.findMany({
    where: {
      deletedAt: null,
      publicationStatus: PublicationStatus.PUBLISHED,
    },
    include: catalogInclude,
    orderBy: { popularityScore: 'desc' },
    take: 12,
  });
}

export async function getRecommendedCatalog(userId?: string, limit = 10) {
  const published = await prisma.content.findMany({
    where: { deletedAt: null, publicationStatus: PublicationStatus.PUBLISHED },
    include: catalogInclude,
    orderBy: { popularityScore: 'desc' },
    take: 40,
  });

  const candidates = published.map((c) => ({
    content_id: c.id,
    title: c.title,
    categories: c.categories.map((cc) => cc.category.slug),
    genres: c.genres.map((gg) => gg.genre.slug),
    release_year: c.releaseYear,
    popularity_score: c.popularityScore,
    is_featured: c.isFeatured,
    required_tier: c.requiredTier,
  }));

  const historyRows = userId
    ? await prisma.watchProgress.findMany({
        where: { userId },
        include: {
          content: {
            include: {
              categories: { include: { category: true } },
              genres: { include: { genre: true } },
            },
          },
        },
        orderBy: { lastWatchedAt: 'desc' },
        take: 20,
      })
    : [];

  const watchHistory = historyRows.map((h) => ({
    content_id: h.contentId,
    categories: h.content.categories.map((cc) => cc.category.slug),
    genres: h.content.genres.map((gg) => gg.genre.slug),
    completion_ratio: h.completionRatio,
    watched_seconds: h.positionSeconds,
  }));

  const ranked = await mediaServiceClient.rankRecommendations({
    user_id: userId,
    watch_history: watchHistory,
    candidates,
    limit,
  });

  if (ranked) {
    const byId = new Map(published.map((c) => [c.id, c]));
    return {
      algorithm: ranked.algorithm,
      isColdStart: ranked.is_cold_start,
      items: ranked.recommendations
        .map((r) => ({
          content: byId.get(r.content_id),
          score: r.score,
          reasons: r.reasons,
          scoreBreakdown: r.score_breakdown,
        }))
        .filter((x) => Boolean(x.content)),
    };
  }

  return {
    algorithm: 'express_popularity_fallback',
    isColdStart: historyRows.length === 0,
    items: published.slice(0, limit).map((c) => ({
      content: c,
      score: c.popularityScore,
      reasons: ['Popular on StreamSphere'],
      scoreBreakdown: { popularity: c.popularityScore },
    })),
  };
}

export async function getContentByIdOrSlug(idOrSlug: string, allowUnpublished = false) {
  const item = await prisma.content.findFirst({
    where: {
      deletedAt: null,
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    include: catalogInclude,
  });
  if (!item) {
    throw new NotFoundError('Content item not found');
  }
  if (!allowUnpublished && item.publicationStatus !== PublicationStatus.PUBLISHED) {
    throw new NotFoundError('Content item is not published');
  }
  return item;
}

export async function createContent(
  actorId: string,
  payload: {
    title: string;
    slug: string;
    description: string;
    synopsis: string;
    releaseYear: number;
    durationSeconds?: number;
    language?: string;
    ageRating?: string;
    contentType?: ContentType;
    visibility?: ContentVisibility;
    requiredTier?: SubscriptionTier;
    isFeatured?: boolean;
    categoryIds?: string[];
    genreIds?: string[];
    tags?: string[];
    director?: string;
    studio?: string;
    country?: string;
  },
  requestId?: string,
) {
  const existing = await prisma.content.findUnique({ where: { slug: payload.slug } });
  if (existing) {
    throw new ConflictError('Content slug already exists');
  }

  const created = await prisma.content.create({
    data: {
      title: payload.title,
      slug: payload.slug,
      description: payload.description,
      synopsis: payload.synopsis,
      releaseYear: payload.releaseYear,
      durationSeconds: payload.durationSeconds ?? 0,
      language: payload.language ?? 'en',
      ageRating: payload.ageRating ?? 'PG-13',
      contentType: payload.contentType ?? ContentType.MOVIE,
      visibility: payload.visibility ?? ContentVisibility.SUBSCRIBER_ONLY,
      requiredTier: payload.requiredTier ?? SubscriptionTier.BASIC,
      isFeatured: payload.isFeatured ?? false,
      thumbnailUrl: '/api/v1/catalog/assets/sample-poster.svg',
      posterUrl: '/api/v1/catalog/assets/sample-poster.svg',
      createdById: actorId,
      categories: payload.categoryIds?.length
        ? { create: payload.categoryIds.map((categoryId) => ({ categoryId })) }
        : undefined,
      genres: payload.genreIds?.length
        ? { create: payload.genreIds.map((genreId) => ({ genreId })) }
        : undefined,
      tags: payload.tags?.length ? { create: payload.tags.map((tag) => ({ tag })) } : undefined,
      metadata: {
        create: {
          director: payload.director,
          studio: payload.studio,
          country: payload.country ?? 'US',
        },
      },
      entitlementRules: {
        create: {
          requiredTier: payload.requiredTier ?? SubscriptionTier.BASIC,
          allowTrial: true,
          isActive: true,
        },
      },
    },
    include: catalogInclude,
  });

  await cacheDel('catalog:featured');
  await recordAuditLog({
    actorId,
    action: 'CONTENT_CREATED',
    resourceType: 'Content',
    resourceId: created.id,
    requestId,
  });
  return created;
}

export async function updateContent(
  id: string,
  actorId: string,
  payload: Record<string, unknown>,
  requestId?: string,
) {
  const existing = await prisma.content.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    throw new NotFoundError('Content item not found');
  }

  const {
    categoryIds,
    genreIds,
    director,
    studio,
    country,
    ...contentFields
  } = payload as {
    categoryIds?: string[];
    genreIds?: string[];
    director?: string;
    studio?: string;
    country?: string;
    [k: string]: unknown;
  };

  const updated = await prisma.$transaction(async (tx) => {
    if (Array.isArray(categoryIds)) {
      await tx.contentCategory.deleteMany({ where: { contentId: id } });
      if (categoryIds.length > 0) {
        await tx.contentCategory.createMany({
          data: categoryIds.map((categoryId) => ({ contentId: id, categoryId })),
        });
      }
    }
    if (Array.isArray(genreIds)) {
      await tx.contentGenre.deleteMany({ where: { contentId: id } });
      if (genreIds.length > 0) {
        await tx.contentGenre.createMany({
          data: genreIds.map((genreId) => ({ contentId: id, genreId })),
        });
      }
    }
    if (director !== undefined || studio !== undefined || country !== undefined) {
      await tx.contentMetadata.upsert({
        where: { contentId: id },
        update: { director, studio, country },
        create: { contentId: id, director, studio, country },
      });
    }
    return tx.content.update({
      where: { id },
      data: contentFields as Prisma.ContentUpdateInput,
      include: catalogInclude,
    });
  });

  await cacheDel('catalog:featured');
  await recordAuditLog({
    actorId,
    action: 'CONTENT_UPDATED',
    resourceType: 'Content',
    resourceId: id,
    requestId,
  });
  return updated;
}

export async function publishContent(id: string, actorId: string, roles: RoleName[], requestId?: string) {
  if (!roles.includes(RoleName.ADMIN) && !roles.includes(RoleName.CONTENT_EDITOR)) {
    throw new ForbiddenError();
  }
  const existing = await prisma.content.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    throw new NotFoundError('Content item not found');
  }
  const updated = await prisma.content.update({
    where: { id },
    data: {
      publicationStatus: PublicationStatus.PUBLISHED,
      publishedAt: new Date(),
    },
    include: catalogInclude,
  });
  await cacheDel('catalog:featured');
  await recordAuditLog({
    actorId,
    action: 'CONTENT_PUBLISHED',
    resourceType: 'Content',
    resourceId: id,
    requestId,
  });
  return updated;
}

export async function softDeleteContent(id: string, actorId: string, requestId?: string) {
  const existing = await prisma.content.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    throw new NotFoundError('Content item not found');
  }
  await prisma.content.update({
    where: { id },
    data: { deletedAt: new Date(), publicationStatus: PublicationStatus.ARCHIVED },
  });
  await cacheDel('catalog:featured');
  await recordAuditLog({
    actorId,
    action: 'CONTENT_DELETED',
    resourceType: 'Content',
    resourceId: id,
    requestId,
  });
}
