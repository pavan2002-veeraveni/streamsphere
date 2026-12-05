import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('X-Request-Id');
  const requestId = incoming && incoming.trim().length > 0 ? incoming.trim() : `req-${crypto.randomUUID()}`;
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
