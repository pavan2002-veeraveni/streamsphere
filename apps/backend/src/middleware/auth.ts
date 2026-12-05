import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RoleName } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../database/prisma';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export interface AuthUserContext {
  userId: string;
  email: string;
  roles: RoleName[];
  permissions: string[];
  deviceId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserContext;
    }
  }
}

interface AccessJwtPayload {
  sub: string;
  email: string;
  roles: RoleName[];
  permissions: string[];
  deviceId?: string;
}

function parseBearer(req: Request): string | null {
  const header = req.header('Authorization');
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = parseBearer(req);
    if (!token) {
      throw new UnauthorizedError('UNAUTHORIZED', 'Missing Bearer access token');
    }
    let decoded: AccessJwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessJwtPayload;
    } catch (err) {
      if ((err as Error).name === 'TokenExpiredError') {
        throw new UnauthorizedError('TOKEN_EXPIRED', 'Access token has expired');
      }
      throw new UnauthorizedError('INVALID_TOKEN', 'Invalid access token');
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: { id: true, status: true, deletedAt: true },
    });

    if (!user || user.deletedAt || user.status !== 'ACTIVE') {
      throw new UnauthorizedError('ACCOUNT_INACTIVE', 'User account is inactive or deleted');
    }

    req.user = {
      userId: decoded.sub,
      email: decoded.email,
      roles: decoded.roles ?? [],
      permissions: decoded.permissions ?? [],
      deviceId: decoded.deviceId,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = parseBearer(req);
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessJwtPayload;
    req.user = {
      userId: decoded.sub,
      email: decoded.email,
      roles: decoded.roles ?? [],
      permissions: decoded.permissions ?? [],
      deviceId: decoded.deviceId,
    };
  } catch {
    // Optional auth ignores invalid/expired token and treats request as guest
  }
  next();
}

export function requireRoles(...allowedRoles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      next(new ForbiddenError('FORBIDDEN', `Requires one of roles: ${allowedRoles.join(', ')}`));
      return;
    }
    next();
  };
}

export function requirePermissions(...required: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (req.user.roles.includes(RoleName.ADMIN)) {
      next();
      return;
    }
    const hasAll = required.every((p) => req.user!.permissions.includes(p));
    if (!hasAll) {
      next(new ForbiddenError('FORBIDDEN', `Missing required permission(s): ${required.join(', ')}`));
      return;
    }
    next();
  };
}
