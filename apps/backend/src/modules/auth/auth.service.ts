import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { RoleName } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function generateRawRefreshToken(): string {
  return crypto.randomBytes(48).toString('hex');
}

export async function loadUserAuthContext(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: { include: { permission: true } },
            },
          },
        },
      },
      subscriptions: {
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!user || user.deletedAt || user.status !== 'ACTIVE') {
    throw new UnauthorizedError('ACCOUNT_INACTIVE', 'User account is inactive or unavailable');
  }

  const roles = user.userRoles.map((ur) => ur.role.name);
  const permSet = new Set<string>();
  for (const ur of user.userRoles) {
    for (const rp of ur.role.rolePermissions) {
      permSet.add(rp.permission.code);
    }
  }

  return {
    user,
    roles,
    permissions: Array.from(permSet),
    latestSubscription: user.subscriptions[0] ?? null,
  };
}

function signAccessToken(payload: {
  userId: string;
  email: string;
  roles: RoleName[];
  permissions: string[];
  deviceId?: string;
}): string {
  return jwt.sign(
    {
      sub: payload.userId,
      email: payload.email,
      roles: payload.roles,
      permissions: payload.permissions,
      deviceId: payload.deviceId,
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

export async function registerViewer(params: {
  email: string;
  password: string;
  fullName: string;
  deviceName?: string;
  deviceFingerprint?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}) {
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new ConflictError('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
  }

  const passwordHash = await bcrypt.hash(params.password, 10);
  const viewerRole = await prisma.role.upsert({
    where: { name: RoleName.VIEWER },
    update: {},
    create: { name: RoleName.VIEWER, description: 'Viewer role' },
  });
  const freePlan = await prisma.subscriptionPlan.findUnique({ where: { code: 'FREE' } });

  const createdUser = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        fullName: params.fullName.trim(),
        emailVerified: true,
      },
    });
    await tx.userRole.create({
      data: { userId: user.id, roleId: viewerRole.id },
    });
    if (freePlan) {
      const now = new Date();
      await tx.subscription.create({
        data: {
          userId: user.id,
          planId: freePlan.id,
          status: 'ACTIVE',
          currentPeriodStart: now,
          currentPeriodEnd: new Date(now.getTime() + 365 * 86400_000),
        },
      });
    }
    return user;
  });

  await recordAuditLog({
    actorId: createdUser.id,
    action: 'USER_REGISTERED',
    resourceType: 'User',
    resourceId: createdUser.id,
    ipAddress: params.ipAddress,
    requestId: params.requestId,
  });

  return loginUser({
    email: normalizedEmail,
    password: params.password,
    deviceName: params.deviceName,
    deviceFingerprint: params.deviceFingerprint,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    requestId: params.requestId,
  });
}

export async function loginUser(params: {
  email: string;
  password: string;
  deviceName?: string;
  deviceFingerprint?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}) {
  const normalizedEmail = params.email.trim().toLowerCase();
  const userRecord = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!userRecord || userRecord.deletedAt || userRecord.status !== 'ACTIVE') {
    throw new UnauthorizedError('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const matches = await bcrypt.compare(params.password, userRecord.passwordHash);
  if (!matches) {
    throw new UnauthorizedError('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const ctx = await loadUserAuthContext(userRecord.id);
  const fingerprint = params.deviceFingerprint || `web-${crypto.createHash('sha256').update(params.userAgent || 'default').digest('hex').slice(0, 16)}`;

  const device = await prisma.userDevice.upsert({
    where: { userId_deviceFingerprint: { userId: userRecord.id, deviceFingerprint: fingerprint } },
    update: {
      lastSeenAt: new Date(),
      isRevoked: false,
      userAgent: params.userAgent,
      ...(params.deviceName ? { deviceName: params.deviceName } : {}),
    },
    create: {
      userId: userRecord.id,
      deviceFingerprint: fingerprint,
      deviceName: params.deviceName || 'Web Browser',
      deviceType: 'WEB',
      userAgent: params.userAgent,
    },
  });

  const refreshExpiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400_000);
  const rawRefresh = generateRawRefreshToken();
  const familyId = crypto.randomUUID();

  await prisma.$transaction(async (tx) => {
    await tx.loginSession.create({
      data: {
        userId: userRecord.id,
        deviceId: device.id,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        expiresAt: refreshExpiresAt,
      },
    });
    await tx.refreshToken.create({
      data: {
        userId: userRecord.id,
        tokenHash: hashToken(rawRefresh),
        familyId,
        deviceId: device.id,
        expiresAt: refreshExpiresAt,
      },
    });
  });

  const accessToken = signAccessToken({
    userId: userRecord.id,
    email: userRecord.email,
    roles: ctx.roles,
    permissions: ctx.permissions,
    deviceId: device.id,
  });

  await recordAuditLog({
    actorId: userRecord.id,
    action: 'USER_LOGIN',
    resourceType: 'User',
    resourceId: userRecord.id,
    ipAddress: params.ipAddress,
    requestId: params.requestId,
    details: { deviceId: device.id },
  });

  return {
    accessToken,
    refreshToken: rawRefresh,
    device,
    user: {
      id: ctx.user.id,
      email: ctx.user.email,
      fullName: ctx.user.fullName,
      roles: ctx.roles,
      permissions: ctx.permissions,
      subscription: ctx.latestSubscription,
    },
  };
}

export async function rotateRefreshToken(rawRefreshToken: string, ipAddress?: string, requestId?: string) {
  const tokenHash = hashToken(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!existing) {
    throw new UnauthorizedError('INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }

  // Reuse detection: if token was already revoked, revoke entire family immediately
  if (existing.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      actorId: existing.userId,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      resourceType: 'RefreshToken',
      resourceId: existing.id,
      ipAddress,
      requestId,
      details: { familyId: existing.familyId },
    });
    throw new UnauthorizedError('REFRESH_TOKEN_REUSE_DETECTED', 'Refresh token reuse detected; session family revoked');
  }

  if (existing.expiresAt < new Date()) {
    throw new UnauthorizedError('REFRESH_TOKEN_EXPIRED', 'Refresh token has expired');
  }

  const ctx = await loadUserAuthContext(existing.userId);
  const nextRaw = generateRawRefreshToken();
  const nextExpiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400_000);

  await prisma.$transaction(async (tx) => {
    const nextRecord = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        tokenHash: hashToken(nextRaw),
        familyId: existing.familyId,
        deviceId: existing.deviceId,
        expiresAt: nextExpiresAt,
      },
    });
    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedByTokenId: nextRecord.id },
    });
  });

  const accessToken = signAccessToken({
    userId: ctx.user.id,
    email: ctx.user.email,
    roles: ctx.roles,
    permissions: ctx.permissions,
    deviceId: existing.deviceId ?? undefined,
  });

  return {
    accessToken,
    refreshToken: nextRaw,
  };
}

export async function logoutUser(userId: string, rawRefreshToken?: string) {
  if (rawRefreshToken) {
    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawRefreshToken) },
    });
    if (existing && existing.userId === userId) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  } else {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await prisma.loginSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeUserDevice(userId: string, deviceId: string) {
  const device = await prisma.userDevice.findFirst({ where: { id: deviceId, userId } });
  if (!device) {
    throw new NotFoundError('Device not found');
  }
  await prisma.$transaction([
    prisma.userDevice.update({ where: { id: deviceId }, data: { isRevoked: true } }),
    prisma.playbackSession.updateMany({
      where: { userId, deviceId, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: 'DEVICE_REVOKED' },
    }),
    prisma.refreshToken.updateMany({
      where: { userId, deviceId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
}
