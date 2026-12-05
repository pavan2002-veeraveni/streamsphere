import { Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma';

export async function recordAuditLog(params: {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actorId: params.actorId ?? null,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      ipAddress: params.ipAddress ?? null,
      requestId: params.requestId ?? null,
      details: (params.details ?? {}) as Prisma.InputJsonValue,
    },
  });
}
