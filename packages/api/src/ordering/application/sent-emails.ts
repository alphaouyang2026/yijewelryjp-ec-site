import type { Logger } from '../../shared-kernel/logger';
import type { Email, Mailer } from '../domain/mailer';
import type { Order, OrderEmail, OrderRepository } from '../domain/order';

/** How many times recording an email is tried, read anew after each conflict. */
const ATTEMPTS = 3;

/**
 * Sends `email`, the email `kind` about the order `orderId` (and its failed
 * refund `refundId`, for a notice of one), and logs it. False if the mail
 * service failed (logged too).
 */
export async function sendOrderEmail(
  { mailer, logger }: { mailer: Mailer; logger: Logger },
  email: Email,
  about: { orderId: string; kind: OrderEmail | 'refund_failure_notice'; refundId?: string },
): Promise<boolean> {
  const { kind, ...ids } = about;
  try {
    await mailer.send(email);
  } catch (error) {
    logger.error('order_email_failed', { ...ids, email: kind, error });
    return false;
  }
  logger.info('order_email_sent', { ...ids, email: kind });
  return true;
}

/**
 * `order` once it records the email `kind` as sent, read anew on a conflict
 * (say, the payment service reported a refund at the same moment). If it
 * cannot be recorded, the email may go again later (logged).
 */
export async function withSentEmail(
  deps: { orders: OrderRepository; logger: Logger },
  order: Order,
  kind: OrderEmail,
): Promise<Order> {
  let current = order;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const stored = await deps.orders.update({ ...current, sentEmails: [...current.sentEmails, kind] });
    if (stored !== 'stale') return stored;
    const latest = await deps.orders.byId(order.id);
    if (!latest) throw new Error(`Order ${order.id} disappeared while its email was recorded`);
    if (latest.sentEmails.includes(kind)) return latest;
    current = latest;
  }
  deps.logger.error('order_email_not_recorded', { orderId: order.id, email: kind });
  return current;
}
