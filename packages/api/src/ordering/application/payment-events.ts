import type { ReleaseStock, SellReservedStock } from '../../catalog/application/stock-reservations';
import type { Clock } from '../../shared-kernel/clock';
import type { Logger } from '../../shared-kernel/logger';
import type { StartUnitOfWork } from '../../shared-kernel/unit-of-work';
import type { GetOwnerNotifications } from '../../store/application/get-owner-notifications';
import type { Email, Mailer } from '../domain/mailer';
import {
  notifyRefundFailure,
  payOrder,
  recordRefund,
  recordRefundState,
  type Order,
  type OrderEmail,
  type OrderRepository,
} from '../domain/order';
import type { OrderPageUrls } from '../domain/order-page-urls';
import type { PaymentEvent, Payments } from '../domain/payments';
import { endCheckout } from './checkout';
import { newOrderNoticeEmail, orderConfirmationEmail, refundFailureNoticeEmail } from './order-emails';
import { sendOrderEmail, withSentEmail } from './sent-emails';

/**
 * How many times an event is applied again, the order read anew, when
 * something changed the order or its products meanwhile.
 */
const ATTEMPTS = 3;

/** The emails a paid order sends, in this order. */
const PAID_ORDER_EMAILS: readonly OrderEmail[] = ['order_confirmation', 'new_order_notice'];

/**
 * What handling payment events needs: its own adapters, of the catalog its
 * stock, and of the store settings where the owner's notices go, and their locale.
 */
type Deps = {
  payments: Payments;
  orders: OrderRepository;
  startUnitOfWork: StartUnitOfWork;
  sellReservedStock: SellReservedStock;
  releaseStock: ReleaseStock;
  ownerNotifications: GetOwnerNotifications;
  mailer: Mailer;
  orderPageUrls: OrderPageUrls;
  clock: Clock;
  logger: Logger;
};

export type PaymentEventHandling =
  /** The request is not from the payment service: nothing is done. */
  | 'invalid'
  /** The event is handled, or it needs nothing (more): the service need not deliver it again. */
  | 'done'
  /** Part of it could not be done now (an email could not be sent): the service should deliver it again. */
  | 'try_again';

export type HandlePaymentEvent = (delivery: { payload: string; headers: Headers }) => Promise<PaymentEventHandling>;

/**
 * Use case: the payment service reports what became of a checkout, or of its
 * payment, in a request to the webhook (its body `payload`, and `headers`),
 * which must be signed by the service. The service may deliver an event more
 * than once, and in any order; each changes the order (and its stock) at
 * most once, and each email goes once, as the order records.
 * An event that does not fit the order's status is logged and ignored.
 * Every failure that may concern a payment is logged as `payment_event_failed`,
 * which the owner is alerted of (packages/infra/lib/alerts.ts counts it).
 */
export function handlePaymentEvent(deps: Deps): HandlePaymentEvent {
  return async ({ payload, headers }) => {
    let event: PaymentEvent | undefined;
    try {
      const verified = await deps.payments.verifyEvent(payload, headers);
      // Anyone may send requests to a public URL: without a signature, it is no failure.
      if (verified === 'unsigned') return 'invalid';
      if (verified === 'invalid') {
        // Most likely the signing secret is wrong, and then no payment is ever recorded.
        paymentEventFailed(deps, 'invalid_signature');
        return 'invalid';
      }
      event = verified;
      const handling = await applied(deps, event);
      if (handling === 'try_again') paymentEventFailed(deps, 'email_failed', event);
      return handling;
    } catch (error) {
      paymentEventFailed(deps, 'exception', event, error);
      throw error;
    }
  };
}

function applied(deps: Deps, event: PaymentEvent): Promise<PaymentEventHandling> | PaymentEventHandling {
  switch (event.type) {
    case 'checkout_completed':
      return checkoutPaid(deps, event);
    case 'checkout_expired':
      return checkoutExpired(deps, event);
    case 'payment_refunded':
      return paymentRefunded(deps, event);
    case 'refund_failed':
      return refundsChanged(deps, event);
    case 'other':
      return 'done';
  }
}

/** Logs a failure the owner is alerted of; `event` once the request is known to deliver one. */
function paymentEventFailed(
  { logger }: Deps,
  reason: 'exception' | 'email_failed' | 'invalid_signature' | 'payment_not_applied',
  event?: PaymentEvent,
  error?: unknown,
) {
  logger.error('payment_event_failed', {
    reason,
    orderId: event && 'orderId' in event ? event.orderId : undefined,
    paymentEventId: event?.id,
    type: event?.type,
    error,
  });
}

/**
 * The customer paid: the order is paid, with the customer's details, and its
 * reserved stock sold, together. Then the customer gets the order
 * confirmation, and the owner the new order notice, those not sent yet; the
 * owner may have shipped the order meanwhile, which does not stop them.
 */
async function checkoutPaid(
  deps: Deps,
  event: Extract<PaymentEvent, { type: 'checkout_completed' }>,
): Promise<PaymentEventHandling> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const order = await deps.orders.byId(event.orderId);
    // The customer paid, for no order: Stripe will not deliver it again, so the owner must be told.
    // An expired order's payment page cannot be paid (it expires first), so a payment for one is a surprise.
    if (!order || order.status === 'expired') {
      paymentEventFailed(deps, 'payment_not_applied', event);
      return 'done';
    }
    if (order.status === 'paid' || order.status === 'shipped') return sendPaidOrderEmails(deps, order);
    if (order.status !== 'pending_payment') return ignored(deps, event, `the order is ${order.status}`);

    const paid = payOrder(order, { customer: event.customer, paidAt: deps.clock.now() });
    if (!paid) return 'done';
    const unit = deps.startUnitOfWork();
    await deps.sellReservedStock({ unit, quantities: paid.lines });
    deps.orders.updateIn(unit, paid);
    if ((await unit.commit()) === 'committed') {
      deps.logger.info('order_paid', { orderId: paid.id, paymentEventId: event.id });
      return sendPaidOrderEmails(deps, { ...paid, version: paid.version + 1 });
    }
  }
  throw new Error(`Could not record the payment of order ${event.orderId}`);
}

/**
 * The payment page expired unpaid: the order expires and its stock is
 * released. An order the customer cancelled expired already.
 */
async function checkoutExpired(
  deps: Deps,
  event: Extract<PaymentEvent, { type: 'checkout_expired' }>,
): Promise<PaymentEventHandling> {
  const order = await deps.orders.byId(event.orderId);
  if (!order) return ignored(deps, event, 'no such order');
  if (order.status === 'expired') return 'done';
  if (order.status !== 'pending_payment') return ignored(deps, event, `the order is ${order.status}`);
  await endCheckout(deps, order, 'payment_page_expired');
  return 'done';
}

/**
 * Some of the order's payment was refunded: the order records how much in
 * all, its status and stock as they are (cancelling an order is the owner's
 * own step). A report the order has already, or an earlier one delivered
 * late, changes nothing. Once a refund of the order failed, refunds no
 * longer only add up, and a late report could undo the failure: the order
 * records the refunds as the payment service has them now instead.
 */
async function paymentRefunded(
  deps: Deps,
  event: Extract<PaymentEvent, { type: 'payment_refunded' }>,
): Promise<PaymentEventHandling> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const order = await deps.orders.byId(event.orderId);
    if (!order) return ignored(deps, event, 'no such order');
    if (order.refundFailures.length > 0) return refundsChanged(deps, event);
    const refunded = recordRefund(order, event.refunded);
    if (!refunded) return 'done';
    if ((await deps.orders.update(refunded)) !== 'stale') {
      refundRecorded(deps, refunded);
      return 'done';
    }
  }
  throw new Error(`Could not record the refund of order ${event.orderId}`);
}

/**
 * A refund of the order's payment changed (one failed): the order records
 * the refunds as the payment service has them now, read after the order,
 * whatever the order of the reports: the refunded amount (less, once one
 * failed) and each failed refund, once. Then the owner is told of each
 * failed refund not told yet, and what to do: refund the customer another
 * way, or, while the order is being cancelled, deal with the cause and
 * continue the cancellation. If an email cannot be sent, the rest wait for
 * the event to be delivered again.
 * The order's status and stock stay as they are.
 */
async function refundsChanged(
  deps: Deps,
  event: Extract<PaymentEvent, { type: 'payment_refunded' | 'refund_failed' }>,
): Promise<PaymentEventHandling> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const order = await deps.orders.byId(event.orderId);
    if (!order) return ignored(deps, event, 'no such order');
    if (!order.checkoutSessionId) return ignored(deps, event, 'the order has no payment');
    const state = await deps.payments.refundState({ checkoutSessionId: order.checkoutSessionId });
    const updated = recordRefundState(order, state, deps.clock.now());
    const stored = updated ? await deps.orders.update(updated) : order;
    if (stored === 'stale') continue;
    if (stored.refunded.yen !== order.refunded.yen) refundRecorded(deps, stored);
    // Recorded failures are only ever added after those the order had.
    for (const { refundId, amount, reason } of stored.refundFailures.slice(order.refundFailures.length)) {
      deps.logger.info('order_refund_failed', { orderId: order.id, refundId, amountYen: amount.yen, reason });
    }
    return sendRefundFailureNotices(deps, stored);
  }
  throw new Error(`Could not record the refunds of order ${event.orderId}`);
}

function refundRecorded({ logger }: Deps, order: Order) {
  logger.info('order_refund_recorded', { orderId: order.id, refundedYen: order.refunded.yen });
}

/**
 * Sends the owner a notice of each failed refund of `order` they were not
 * told of yet (nor resolved), recording each on the order as it goes. Without
 * an address for the owner's notices, each is recorded as told.
 */
async function sendRefundFailureNotices(deps: Deps, order: Order): Promise<PaymentEventHandling> {
  let current = order;
  const owner = await deps.ownerNotifications();
  for (const failure of order.refundFailures) {
    if (failure.ownerNotified || failure.resolvedAt) continue;
    if (owner.email) {
      const email = refundFailureNoticeEmail(current, failure, { to: owner.email, locale: owner.locale });
      const about = { orderId: order.id, kind: 'refund_failure_notice', refundId: failure.refundId } as const;
      if (!(await sendOrderEmail(deps, email, about))) return 'try_again';
    }
    current = await notified(deps, current, failure.refundId);
  }
  return 'done';
}

/** `order` once it records that the owner was told of the failed refund `refundId`, read anew on a conflict. */
async function notified(deps: Deps, order: Order, refundId: string): Promise<Order> {
  let current = order;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const changed = notifyRefundFailure(current, refundId);
    if (!changed) return current;
    const stored = await deps.orders.update(changed);
    if (stored !== 'stale') return stored;
    const latest = await deps.orders.byId(order.id);
    if (!latest) throw new Error(`Order ${order.id} disappeared while a failed refund was recorded`);
    current = latest;
  }
  throw new Error(`Could not record that the owner was told of refund ${refundId} of order ${order.id}`);
}

/** Logs that `event` does not fit its order, which it leaves as it is. */
function ignored({ logger }: Deps, event: Extract<PaymentEvent, { orderId: string }>, why: string): 'done' {
  logger.warn('payment_event_ignored', {
    paymentEventId: event.id,
    type: event.type,
    orderId: event.orderId,
    why,
  });
  return 'done';
}

/**
 * Sends the paid order's emails not sent yet, recording each on the order as
 * it goes. If one fails, the rest wait for the event to be delivered again.
 */
async function sendPaidOrderEmails(deps: Deps, paid: Order): Promise<PaymentEventHandling> {
  let order = paid;
  for (const kind of PAID_ORDER_EMAILS) {
    if (order.sentEmails.includes(kind)) continue;
    const email = await emailOf(deps, kind, order);
    if (email && !(await sendOrderEmail(deps, email, { orderId: order.id, kind }))) return 'try_again';
    order = await withSentEmail(deps, order, kind);
  }
  return 'done';
}

/** The email `kind` about the paid `order`; undefined when it has no one to go to. */
async function emailOf(deps: Deps, kind: OrderEmail, order: Order): Promise<Email | undefined> {
  const { customer } = order;
  if (!customer) throw new Error(`Paid order ${order.id} has no customer`);
  switch (kind) {
    case 'order_confirmation':
      return orderConfirmationEmail(order, customer, deps.orderPageUrls.status(order.locale, order));
    case 'new_order_notice': {
      const owner = await deps.ownerNotifications();
      return owner.email ? newOrderNoticeEmail(order, customer, { to: owner.email, locale: owner.locale }) : undefined;
    }
  }
}
