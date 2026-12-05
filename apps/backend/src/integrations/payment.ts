import crypto from 'node:crypto';
import { env } from '../config/env';

export interface SandboxCheckoutResult {
  provider: string;
  providerTxId: string;
  checkoutUrl: string;
  requiresWebhookConfirmation: boolean;
}

export class SandboxPaymentAdapter {
  public createCheckout(subscriptionId: string, amountCents: number, currency = 'USD'): SandboxCheckoutResult {
    const providerTxId = `sbx_tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    return {
      provider: 'sandbox_pay',
      providerTxId,
      checkoutUrl: `/subscription?sandboxTx=${providerTxId}&sub=${subscriptionId}&amount=${amountCents}&currency=${currency}`,
      requiresWebhookConfirmation: amountCents > 0,
    };
  }

  public signWebhookPayload(rawPayload: string): string {
    return crypto.createHmac('sha256', env.PAYMENT_WEBHOOK_SECRET).update(rawPayload).digest('hex');
  }

  public verifyWebhookSignature(rawPayload: string, providedSignature: string | undefined): boolean {
    if (!providedSignature) return false;
    const expected = this.signWebhookPayload(rawPayload);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(providedSignature, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}

export const paymentAdapter = new SandboxPaymentAdapter();
