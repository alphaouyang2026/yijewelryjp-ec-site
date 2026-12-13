import type { Order, OrderEmail, OrderRepository } from '../domain/order';

/** How many times recording an email is tried, read anew after each conflict. */
const ATTEMPTS = 3;

/**
 * `order` once it records the email `kind` as sent, read anew on a conflict
 * (say, the payment service reported a refund at the same moment). If it
 * cannot be recorded, the email may go again later (logged).
 */
export async function withSentEmail(
  deps: { orders: OrderRepository },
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
  console.error('Could not record an email sent about an order', { orderId: order.id, email: kind });
  return current;
}
