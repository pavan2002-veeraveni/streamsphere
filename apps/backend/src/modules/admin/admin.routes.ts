import { Router } from 'express';
import { Prisma, RoleName, UserStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { NotFoundError } from '../../utils/errors';
import { buildPagination, sendSuccess } from '../../utils/response';
import { recordAuditLog } from '../audit/audit.service';

const router = Router();

router.get(
  '/users',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.SUBSCRIPTION_SUPPORT),
  async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      const where: Prisma.UserWhereInput = {
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { fullName: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      const [users, total] = await Promise.all([
        prisma.user.findMany({
          where,
          select: {
            id: true,
            email: true,
            fullName: true,
            status: true,
            createdAt: true,
            userRoles: { include: { role: true } },
            subscriptions: {
              include: { plan: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.user.count({ where }),
      ]);

      sendSuccess(res, users, 'Users retrieved', 200, buildPagination(page, limit, total));
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/users/:id/support-profile',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.SUBSCRIPTION_SUPPORT),
  async (req, res, next) => {
    try {
      const user = await prisma.user.findUnique({
        where: { id: String(req.params.id) },
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          createdAt: true,
          subscriptions: { include: { plan: true }, orderBy: { createdAt: 'desc' } },
          transactions: { orderBy: { createdAt: 'desc' }, take: 25 },
          entitlementEvents: { orderBy: { createdAt: 'desc' }, take: 25 },
          devices: { orderBy: { lastSeenAt: 'desc' } },
        },
      });
      if (!user) throw new NotFoundError('User not found');
      sendSuccess(res, user, 'Support profile retrieved');
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  '/users/:id/roles',
  authenticate,
  requireRoles(RoleName.ADMIN),
  validateRequest({ body: z.object({ roles: z.array(z.nativeEnum(RoleName)).min(1) }) }),
  async (req, res, next) => {
    try {
      const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
      if (!user) throw new NotFoundError('User not found');

      const roleRows = await prisma.role.findMany({ where: { name: { in: req.body.roles } } });
      await prisma.$transaction([
        prisma.userRole.deleteMany({ where: { userId: user.id } }),
        prisma.userRole.createMany({
          data: roleRows.map((r) => ({ userId: user.id, roleId: r.id })),
        }),
      ]);

      await recordAuditLog({
        actorId: req.user!.userId,
        action: 'USER_ROLES_UPDATED',
        resourceType: 'User',
        resourceId: user.id,
        requestId: req.requestId,
        details: { roles: req.body.roles },
      });

      sendSuccess(res, { userId: user.id, roles: req.body.roles }, 'User roles updated');
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  '/users/:id/status',
  authenticate,
  requireRoles(RoleName.ADMIN),
  validateRequest({ body: z.object({ status: z.nativeEnum(UserStatus) }) }),
  async (req, res, next) => {
    try {
      const updated = await prisma.user.update({
        where: { id: String(req.params.id) },
        data: { status: req.body.status },
        select: { id: true, email: true, status: true },
      });
      await recordAuditLog({
        actorId: req.user!.userId,
        action: 'USER_STATUS_UPDATED',
        resourceType: 'User',
        resourceId: updated.id,
        requestId: req.requestId,
        details: { status: req.body.status },
      });
      sendSuccess(res, updated, 'User status updated');
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/audit-logs',
  authenticate,
  requireRoles(RoleName.ADMIN, RoleName.SUBSCRIPTION_SUPPORT),
  async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          include: { actor: { select: { id: true, email: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.auditLog.count(),
      ]);
      sendSuccess(res, logs, 'Audit logs retrieved', 200, buildPagination(page, limit, total));
    } catch (err) {
      next(err);
    }
  },
);

router.get('/settings', authenticate, requireRoles(RoleName.ADMIN), async (_req, res, next) => {
  try {
    const settings = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
    sendSuccess(res, settings);
  } catch (err) {
    next(err);
  }
});

router.put(
  '/settings',
  authenticate,
  requireRoles(RoleName.ADMIN),
  validateRequest({
    body: z.object({
      key: z.string().min(2).max(120),
      value: z.record(z.unknown()),
      description: z.string().max(300).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const updated = await prisma.systemSetting.upsert({
        where: { key: req.body.key },
        update: {
          value: req.body.value as Prisma.InputJsonValue,
          description: req.body.description,
          updatedById: req.user!.userId,
        },
        create: {
          key: req.body.key,
          value: req.body.value as Prisma.InputJsonValue,
          description: req.body.description,
          updatedById: req.user!.userId,
        },
      });
      await recordAuditLog({
        actorId: req.user!.userId,
        action: 'SYSTEM_SETTING_UPDATED',
        resourceType: 'SystemSetting',
        resourceId: req.body.key,
        requestId: req.requestId,
      });
      sendSuccess(res, updated, 'System setting saved');
    } catch (err) {
      next(err);
    }
  },
);

export default router;
