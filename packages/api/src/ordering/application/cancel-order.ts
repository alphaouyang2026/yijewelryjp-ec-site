import type { ReturnSoldStock } from '../../catalog/application/stock-reservations';
import type { Clock } from '../../shared-kernel/clock';
import type { Locale } from '../../shared-kernel/locale';
import type { StartUnitOfWork, UnitOfWork } from '../../shared-kernel/unit-of-work';
import type { Mailer } from '../domain/mailer';
import {
  cancelOrder as cancelledOrder,
  dropCancellation,
  isCancelling,
  startCancellation,
  type Order,
  type OrderEmail,
  type OrderRepository,
} from '../domain/order';
import type { OrderPageUrls } from '../domain/order-page-urls';
import type { Payments } from '../domain/payments';
import { adminOrderView, type AdminOrderView } from './manage-orders';
import { cancellationNoticeEmail } from './order-emails';

/**
 * How many times a write is made again, the order read anew, when something
 * changed it meanwhile (say, the payment service's report of the refund).
 */
const ATTEMPTS = 3;

type Deps = {
  orders: OrderRepository;
  payments: Payments;
  startUnitOfWork: StartUnitOfWork;
  returnSoldStock: ReturnSoldStock;
  mailer: Mailer;
  orderPageUrls: OrderPageUrls;
  clock: Clock;
};

export type CancelOrder = (command: {
  orderNumber: string;
  /** The version the owner saw. */
  version: number;
  /** The locale of the order the answer has. */
  locale: Locale;
}) => Promise<
  /** Refunded in full, cancelled and its stock returned; the order says whether the customer was told. */
  | { outcome: 'cancelled'; order: AdminOrderView }
  /**
   * The refund is not confirmed yet (it is pending, or the payment service's
   * answer was lost), or the order could not be cancelled yet: the
   * cancellation stays in progress, for the owner to continue.
   */
  | { outcome: 'processing'; order: AdminOrderView }
  | { outcome: 'not_found' }
  /** The order changed since the owner saw it: nothing is done. */
  | { outcome: 'stale' }
  /** Only a paid order can be cancelled. */
  | { outcome: 'invalid_status_transition' }
  /** The payment service refused the refund, and none is under way: the order stays paid, and can ship. */
  | { outcome: 'refund_refused' }
>;

/**
 * Use case: the owner cancels a paid order, not shipped, refunding its
 * payment in full (docs/designs/15-cancel-orders-and-refunds.md). First the
 * order gets the cancellation mark, so it cannot ship meanwhile; then the
 * payment is refunded; once it is refunded in full, the order is cancelled
 * and what it sold goes back to stock, together; then the customer is told.
 * While the refund is not confirmed, the cancellation stays in progress: the
 * owner continues it the same way, which never refunds twice.
 */
export function cancelOrder(deps: Deps): CancelOrder {
  return async ({ orderNumber, version, locale }) => {
    const order = await deps.orders.byId(orderNumber);
    if (!order) return { outcome: 'not_found' };
    if (order.version !== version) return { outcome: 'stale' };
    if (order.status !== 'paid') return { outcome: 'invalid_status_transition' };

    let marked = order;
    const started = startCancellation(order, deps.clock.now());
    if (started) {
      const stored = await deps.orders.update(started);
      if (stored === 'stale') return { outcome: 'stale' };
      marked = stored;
    }

    const { checkoutSessionId } = marked;
    if (!checkoutSessionId) throw new Error(`Paid order ${marked.id} has no checkout session`);
    const refund = await deps.payments.refundInFull({ checkoutSessionId, orderId: marked.id, total: marked.total });
    switch (refund) {
      case 'fully_refunded':
        return cancelRefunded(deps, order, locale);
      case 'processing':
        return processing(deps, marked, locale);
      case 'refused':
        return refundRefused(deps, marked, locale);
    }
  };
}

/**
 * The payment is refunded in full: the order is cancelled and its stock
 * returned in one unit of work, read anew on a conflict, resolving the
 * refunds that failed before (this refund covered them). If another request
 * cancelled it meanwhile, so be it. A refund that failed since `seen` was
 * read stops it: refunded in full is no longer sure.
 */
async function cancelRefunded(
  deps: Deps,
  seen: Order,
  locale: Locale,
): ReturnType<CancelOrder> {
  const known = new Set(seen.refundFailures.map((failure) => failure.refundId));
  let latest = seen;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const read = await deps.orders.byId(seen.id);
    if (!read) throw new Error(`Order ${seen.id} disappeared while it was cancelled`);
    latest = read;
    if (latest.status === 'cancelled') return { outcome: 'cancelled', order: adminOrderView(latest, locale) };
    if (!isCancelling(latest)) return { outcome: 'stale' };
    if (latest.refundFailures.some((failure) => !known.has(failure.refundId))) {
      return { outcome: 'processing', order: adminOrderView(latest, locale) };
    }

    const unit = deps.startUnitOfWork();
    const unreturned = await deps.returnSoldStock({ unit, quantities: latest.lines });
    const cancelled = cancelledOrder(latest, unreturned, deps.clock.now());
    if (!cancelled) throw new Error(`Order ${latest.id} could not be cancelled`);
    deps.orders.updateIn(unit, cancelled);
    const committed = await commit(unit, latest.id);
    if (committed === 'conflict') continue;
    // When the answer was lost, the order says whether the unit was committed.
    const stored = committed === 'committed' ? { ...cancelled, version: cancelled.version + 1 } : await deps.orders.byId(latest.id);
    if (stored?.status !== 'cancelled') continue;
    return { outcome: 'cancelled', order: adminOrderView(await withCancellationNotice(deps, stored), locale) };
  }
  return { outcome: 'processing', order: adminOrderView(latest, locale) };
}

/** Commits `unit`; 'unknown' if the database's answer was lost (logged), so it may or may not be committed. */
async function commit(unit: UnitOfWork, orderId: string): Promise<'committed' | 'conflict' | 'unknown'> {
  try {
    return await unit.commit();
  } catch (error) {
    console.warn('Cancelling an order may not have been committed', { orderId, error });
    return 'unknown';
  }
}

/** The refund is not confirmed yet: the order as it is now, its cancellation in progress. */
async function processing(deps: Deps, marked: Order, locale: Locale): ReturnType<CancelOrder> {
  return { outcome: 'processing', order: adminOrderView((await deps.orders.byId(marked.id)) ?? marked, locale) };
}

/**
 * The payment service refused the refund, and none is under way: the
 * cancellation mark goes, read anew on a conflict. If it could not be
 * dropped, the cancellation stays in progress for the owner to continue.
 */
async function refundRefused(deps: Deps, marked: Order, locale: Locale): ReturnType<CancelOrder> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const latest = await deps.orders.byId(marked.id);
    if (!latest) throw new Error(`Order ${marked.id} disappeared while it was cancelled`);
    const dropped = dropCancellation(latest);
    if (!dropped) return { outcome: 'refund_refused' };
    if ((await deps.orders.update(dropped)) !== 'stale') return { outcome: 'refund_refused' };
  }
  return processing(deps, marked, locale);
}

export type SendCancellationNotice = (command: { orderNumber: string; locale: Locale }) => Promise<
  | { outcome: 'sent'; order: AdminOrderView }
  | { outcome: 'not_found' }
  /** Only a cancelled order has a notice to send. */
  | { outcome: 'invalid_status_transition' }
>;

/**
 * Use case: the owner sends a cancelled order's notice that could not be sent
 * when it was cancelled. Sent once: a notice sent already is not sent again.
 */
export function sendCancellationNotice(deps: Pick<Deps, 'orders' | 'mailer' | 'orderPageUrls'>): SendCancellationNotice {
  return async ({ orderNumber, locale }) => {
    const order = await deps.orders.byId(orderNumber);
    if (!order) return { outcome: 'not_found' };
    if (order.status !== 'cancelled') return { outcome: 'invalid_status_transition' };
    return { outcome: 'sent', order: adminOrderView(await withCancellationNotice(deps, order), locale) };
  };
}

/**
 * The cancelled `order` once the customer has been sent its notice, recorded
 * on it; as it is if it went already, or if the mail service fails (logged).
 */
async function withCancellationNotice(
  deps: Pick<Deps, 'orders' | 'mailer' | 'orderPageUrls'>,
  order: Order,
): Promise<Order> {
  const { customer } = order;
  if (order.sentEmails.includes('cancellation_notice')) return order;
  if (!customer) throw new Error(`Cancelled order ${order.id} has no customer`);
  try {
    await deps.mailer.send(cancellationNoticeEmail(order, customer, deps.orderPageUrls.status(order.locale, order)));
  } catch (error) {
    console.error('Sending an email about an order failed', { orderId: order.id, email: 'cancellation_notice', error });
    return order;
  }
  return withSentEmail(deps, order, 'cancellation_notice');
}

/**
 * `order` once it records the email `kind` as sent, read anew on a conflict
 * (the payment service's report of the refund may come at the same moment).
 * If it cannot be recorded, the email may go again later (logged).
 */
async function withSentEmail(deps: Pick<Deps, 'orders'>, order: Order, kind: OrderEmail): Promise<Order> {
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
