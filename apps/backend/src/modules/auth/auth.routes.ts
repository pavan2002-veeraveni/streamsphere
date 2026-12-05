import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { prisma } from '../../database/prisma';
import { sendSuccess } from '../../utils/response';
import {
  loadUserAuthContext,
  loginUser,
  logoutUser,
  registerViewer,
  revokeUserDevice,
  rotateRefreshToken,
} from './auth.service';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  deviceName: z.string().max(100).optional(),
  deviceFingerprint: z.string().max(128).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceName: z.string().max(100).optional(),
  deviceFingerprint: z.string().max(128).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16).optional(),
});

router.post('/register', validateRequest({ body: registerSchema }), async (req, res, next) => {
  try {
    const result = await registerViewer({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    res.cookie('ss_refresh', result.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 86400_000,
    });
    sendSuccess(res, result, 'Registration successful', 201);
  } catch (err) {
    next(err);
  }
});

router.post('/login', validateRequest({ body: loginSchema }), async (req, res, next) => {
  try {
    const result = await loginUser({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    res.cookie('ss_refresh', result.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 86400_000,
    });
    sendSuccess(res, result, 'Login successful');
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', validateRequest({ body: refreshSchema }), async (req, res, next) => {
  try {
    const token = req.body.refreshToken || req.cookies?.ss_refresh;
    if (!token) {
      res.status(401).json({
        success: false,
        message: 'Refresh token is required',
        error: { code: 'UNAUTHORIZED' },
        requestId: req.requestId,
      });
      return;
    }
    const result = await rotateRefreshToken(token, req.ip, req.requestId);
    res.cookie('ss_refresh', result.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 86400_000,
    });
    sendSuccess(res, result, 'Token rotated successfully');
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const rawRefresh = req.body?.refreshToken || req.cookies?.ss_refresh;
    await logoutUser(req.user!.userId, rawRefresh);
    res.clearCookie('ss_refresh', { path: '/' });
    sendSuccess(res, { loggedOut: true }, 'Logged out successfully');
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const ctx = await loadUserAuthContext(req.user!.userId);
    sendSuccess(res, {
      id: ctx.user.id,
      email: ctx.user.email,
      fullName: ctx.user.fullName,
      avatarUrl: ctx.user.avatarUrl,
      status: ctx.user.status,
      roles: ctx.roles,
      permissions: ctx.permissions,
      subscription: ctx.latestSubscription,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/devices', authenticate, async (req, res, next) => {
  try {
    const devices = await prisma.userDevice.findMany({
      where: { userId: req.user!.userId },
      orderBy: { lastSeenAt: 'desc' },
    });
    sendSuccess(res, devices);
  } catch (err) {
    next(err);
  }
});

router.delete('/devices/:deviceId', authenticate, async (req, res, next) => {
  try {
    await revokeUserDevice(req.user!.userId, String(req.params.deviceId));
    sendSuccess(res, { revoked: true }, 'Device revoked');
  } catch (err) {
    next(err);
  }
});

export default router;
