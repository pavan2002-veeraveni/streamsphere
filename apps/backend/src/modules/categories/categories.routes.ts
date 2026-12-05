import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ConflictError, NotFoundError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';

const router = Router();

const categoryBodySchema = z.object({
  name: z.string().min(2).max(80),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/),
  description: z.string().max(400).optional(),
  sortOrder: z.coerce.number().int().min(0).default(0),
});

router.get('/', async (_req, res, next) => {
  try {
    const [categories, genres] = await Promise.all([
      prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.genre.findMany({ orderBy: { name: 'asc' } }),
    ]);
    sendSuccess(res, { categories, genres });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.CONTENT_EDITOR),
  validateRequest({ body: categoryBodySchema }),
  async (req, res, next) => {
    try {
      const exists = await prisma.category.findFirst({
        where: { OR: [{ slug: req.body.slug }, { name: req.body.name }] },
      });
      if (exists) throw new ConflictError('Category name or slug already exists');
      const created = await prisma.category.create({ data: req.body });
      sendSuccess(res, created, 'Category created', 201);
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  '/:id',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.CONTENT_EDITOR),
  validateRequest({ body: categoryBodySchema.partial() }),
  async (req, res, next) => {
    try {
      const existing = await prisma.category.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new NotFoundError('Category not found');
      const updated = await prisma.category.update({
        where: { id: String(req.params.id) },
        data: req.body,
      });
      sendSuccess(res, updated, 'Category updated');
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
      const existing = await prisma.category.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new NotFoundError('Category not found');
      await prisma.category.delete({ where: { id: String(req.params.id) } });
      sendSuccess(res, { deleted: true }, 'Category deleted');
    } catch (err) {
      next(err);
    }
  },
);

export default router;
