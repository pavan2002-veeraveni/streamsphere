import { prisma } from '../database/prisma';
import { logger } from '../config/logger';

export class EmailNotificationAdapter {
  /**
   * Sandbox email adapter: persists notification record in PostgreSQL and logs delivery.
   */
  public async sendNotification(params: {
    userId: string;
    type: string;
    title: string;
    body: string;
    channel?: 'EMAIL' | 'IN_APP';
  }): Promise<void> {
    await prisma.notification.create({
      data: {
        userId: params.userId,
        channel: params.channel ?? 'EMAIL',
        type: params.type,
        title: params.title,
        body: params.body,
        status: 'SENT',
      },
    });
    logger.info(
      { userId: params.userId, type: params.type, channel: params.channel ?? 'EMAIL' },
      `[SANDBOX_EMAIL] ${params.title}`,
    );
  }
}

export const emailAdapter = new EmailNotificationAdapter();
