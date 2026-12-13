import type { Locale } from '../../shared-kernel/locale';
import type { LocalizedText } from '../../shared-kernel/localized-text';
import { yen, type Money } from '../../shared-kernel/money';
import type { UnitOfWork } from '../../shared-kernel/unit-of-work';
import { shippingFor, type ShippingRates } from './cart';

/**
 * Pending payment: checkout started, its stock reserved. Paid: the payment
 * service reported the payment. Expired: the checkout ended without one, its
 * stock released. Shipped and cancelled: the owner shipped or cancelled it.
 */
export const ORDER_STATUSES = ['pending_payment', 'paid', 'expired', 'shipped', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * The emails about an order: once it is paid, the customer's order
 * confirmation and the owner's new order notice; once it is shipped, the
 * customer's shipping notice; once the owner cancelled it, the customer's
 * cancellation notice. Each is sent once.
 */
export type OrderEmail = 'order_confirmation' | 'new_order_notice' | 'shipping_notice' | 'cancellation_notice';

/** A line of an order: a variant and how many, as the catalog had it when checkout started (the snapshot). */
export type OrderLine = {
  readonly productSlug: string;
  readonly sku: string;
  readonly productName: LocalizedText;
  readonly variantLabel: LocalizedText;
  /** Tax-inclusive. */
  readonly unitPrice: Money;
  readonly quantity: number;
};

/** Where an order is shipped, in Japan: as the customer entered it on the payment page. */
export type ShippingAddress = {
  /** Who receives the parcel. */
  readonly name: string;
  readonly postalCode: string;
  readonly prefecture: string;
  /** The city, ward, town or village. */
  readonly city: string;
  /** The rest of the address: the district and block number. */
  readonly line1: string;
  /** The building and room, if any. */
  readonly line2?: string;
};

/** The carriers the owner ships with; 'other' is any else, named by the owner. */
export const CARRIERS = ['yamato', 'sagawa', 'japan_post', 'other'] as const;
export type Carrier = (typeof CARRIERS)[number];

/** How a shipped order went: its carrier (named, for 'other') and tracking number, and when it shipped. */
export type Shipment = {
  readonly carrier: Carrier;
  /** The carrier's name, for 'other' only. */
  readonly carrierName?: string;
  readonly trackingNumber: string;
  readonly shippedAt: Date;
};

/** How many of a variant (named by its product's slug and its SKU): what cancelling returns to stock, or could not. */
export type StockLine = { readonly productSlug: string; readonly sku: string; readonly quantity: number };

/**
 * The owner's cancellation of a paid order (the cancellation mark): while the
 * order is still paid, its cancellation is in progress (its refund not yet
 * confirmed), and it cannot ship. Once cancelled, the lines whose product or
 * variant no longer existed, so their quantities could not go back to stock.
 */
export type CancellationOperation = {
  readonly startedAt: Date;
  /** None until the order is cancelled. */
  readonly unreturnedLines: readonly StockLine[];
};

/**
 * Why the payment service could not refund a refund it had started (Stripe's
 * failure reasons); any other it reports is 'unknown'.
 */
export const REFUND_FAILURE_REASONS = [
  'lost_or_stolen_card',
  'expired_or_canceled_card',
  'charge_for_pending_refund_disputed',
  'insufficient_funds',
  'declined',
  'merchant_request',
  'unknown',
] as const;
export type RefundFailureReason = (typeof REFUND_FAILURE_REASONS)[number];

/** A refund of the order's payment that failed, as the payment service reports it: the money went back to the store's balance. */
export type FailedRefund = { readonly refundId: string; readonly amount: Money; readonly reason: RefundFailureReason };

/**
 * A failed refund the order records: the owner is told (`ownerNotified`) and
 * refunds the customer another way, then marks it resolved; or, while the
 * order is being cancelled, deals with the cause and continues the
 * cancellation, which resolves it once the order is cancelled.
 */
export type RefundFailure = FailedRefund & {
  readonly recordedAt: Date;
  readonly ownerNotified: boolean;
  readonly resolvedAt?: Date;
};

/**
 * The refunds of an order's payment as the payment service has them now:
 * how much is refunded, every refund but those that failed or were cancelled
 * (some may still be pending), and each refund that failed.
 */
export type RefundState = { readonly refunded: Money; readonly failed: readonly FailedRefund[] };

/** The customer of a paid order: the contact details and address they gave on the payment page. */
export type Customer = {
  readonly email: string;
  readonly phone?: string;
  readonly shippingAddress: ShippingAddress;
};

/**
 * An order: created when the customer starts checkout, with a snapshot of its
 * lines and prices, the locale the customer ordered in, and its amounts.
 */
export type Order = {
  /** The order number customers and the owner see; also the order's key (see `newOrderNumber`). */
  readonly id: string;
  readonly status: OrderStatus;
  /** The locale the customer ordered in: the payment page's, and later the emails'. */
  readonly locale: Locale;
  readonly lines: readonly OrderLine[];
  readonly subtotal: Money;
  readonly shipping: Money;
  /** Subtotal plus shipping: what the customer pays. */
  readonly total: Money;
  readonly placedAt: Date;
  /**
   * The secret the payment page's return URLs carry, so only the customer who
   * started this checkout can look the order up or cancel it from them.
   */
  readonly checkoutToken: string;
  /** The payment service's checkout session; undefined until it is created. */
  readonly checkoutSessionId?: string;
  /** Who paid, from the payment page; undefined until the order is paid. */
  readonly customer?: Customer;
  readonly paidAt?: Date;
  /** How the owner shipped it; undefined until the order is shipped. */
  readonly shipment?: Shipment;
  /** The owner's cancellation: in progress while the order is paid, done once it is cancelled; undefined if never started. */
  readonly cancellation?: CancellationOperation;
  /** How much of the payment has been refunded so far, as the payment service reports it; nothing until a refund. */
  readonly refunded: Money;
  /** Each refund of the payment that failed, once each (by its id); none until one does. */
  readonly refundFailures: readonly RefundFailure[];
  /** The emails about the order sent so far, so that none is sent twice. */
  readonly sentEmails: readonly OrderEmail[];
  /** 1 when created, one more with each change; each change is saved only onto the version it was made from. */
  readonly version: number;
};

/** The line amount: unit price × quantity, tax-inclusive. */
export function lineAmount(line: OrderLine): Money {
  return yen(line.unitPrice.yen * line.quantity);
}

/**
 * The consumption tax a tax-inclusive `total` includes, at 10%, once per
 * order and rounded down: floor(total × 10 / 110).
 */
export function taxIncluded(total: Money): Money {
  return yen(Math.floor((total.yen * 10) / 110));
}

/**
 * A new order, pending payment, at version 1: `lines` (none empty), with the
 * subtotal and shipping at `rates` (free from the threshold, as for the cart).
 */
export function placeOrder(order: {
  id: string;
  locale: Locale;
  lines: readonly OrderLine[];
  rates: ShippingRates;
  placedAt: Date;
  checkoutToken: string;
}): Order {
  const subtotal = yen(order.lines.reduce((sum, line) => sum + lineAmount(line).yen, 0));
  const shipping = shippingFor(subtotal, order.rates);
  return {
    id: order.id,
    status: 'pending_payment',
    locale: order.locale,
    lines: order.lines,
    subtotal,
    shipping,
    total: yen(subtotal.yen + shipping.yen),
    placedAt: order.placedAt,
    checkoutToken: order.checkoutToken,
    refunded: yen(0),
    refundFailures: [],
    sentEmails: [],
    version: 1,
  };
}

/** The order once its checkout ended without a payment; undefined unless it is pending payment. */
export function expireOrder(order: Order): Order | undefined {
  return order.status === 'pending_payment' ? { ...order, status: 'expired' } : undefined;
}

/** The order once the customer paid it; undefined unless it is pending payment. */
export function payOrder(order: Order, payment: { customer: Customer; paidAt: Date }): Order | undefined {
  return order.status === 'pending_payment'
    ? { ...order, status: 'paid', customer: payment.customer, paidAt: payment.paidAt }
    : undefined;
}

/**
 * The order once the owner shipped it as `shipment`; undefined unless it is
 * paid, and not being cancelled.
 */
export function shipOrder(order: Order, shipment: Shipment): Order | undefined {
  return order.status === 'paid' && !order.cancellation ? { ...order, status: 'shipped', shipment } : undefined;
}

/** Whether the owner's cancellation of the order is in progress: the order is paid, with the cancellation mark. */
export function isCancelling(order: Order): boolean {
  return order.status === 'paid' && order.cancellation !== undefined;
}

/**
 * The paid order with the cancellation mark, from `now`: it can no longer
 * ship while its refund is confirmed. Undefined unless it is paid and has no
 * mark yet.
 */
export function startCancellation(order: Order, now: Date): Order | undefined {
  return order.status === 'paid' && !order.cancellation
    ? { ...order, cancellation: { startedAt: now, unreturnedLines: [] } }
    : undefined;
}

/**
 * The order without its cancellation mark, once the payment service refused
 * its refund: paid as before, and it can ship again. Undefined unless its
 * cancellation is in progress.
 */
export function dropCancellation(order: Order): Order | undefined {
  return isCancelling(order) ? { ...order, cancellation: undefined } : undefined;
}

/**
 * The order cancelled, its payment refunded in full: the refunded amount is
 * its total (or more, as already recorded), and `unreturnedLines` are those
 * whose quantities could not go back to stock. The refunds that failed before
 * are resolved at `now`: the refunds that succeeded make up the total, so the
 * customer has had it all back. Undefined unless its cancellation is in progress.
 */
export function cancelOrder(order: Order, unreturnedLines: readonly StockLine[], now: Date): Order | undefined {
  if (!isCancelling(order) || !order.cancellation) return undefined;
  return {
    ...(resolveRefundFailures(order, now) ?? order),
    status: 'cancelled',
    cancellation: { ...order.cancellation, unreturnedLines },
    refunded: order.refunded.yen >= order.total.yen ? order.refunded : order.total,
  };
}

/**
 * The order once the payment service reported `refunded` of its payment
 * refunded in all, so far; undefined if the order has that much recorded
 * already, or more (the report delivered again, or late: refunds only add
 * up). A refund changes neither the order's status nor its stock. Once a
 * refund of the order failed, refunds no longer only add up: such an order
 * records the refunds as the service has them now instead (`recordRefundState`).
 */
export function recordRefund(order: Order, refunded: Money): Order | undefined {
  return refunded.yen > order.refunded.yen ? { ...order, refunded } : undefined;
}

/**
 * The order with its refunds as the payment service has them now (`state`,
 * read at `now`): the refunded amount as it is, less than before if a refund
 * failed, and each failed refund not yet recorded. Undefined if nothing
 * changes. Neither the order's status nor its stock change.
 */
export function recordRefundState(order: Order, state: RefundState, now: Date): Order | undefined {
  const known = new Set(order.refundFailures.map((failure) => failure.refundId));
  const added = state.failed
    .filter((failed) => !known.has(failed.refundId))
    .map((failed) => ({ ...failed, recordedAt: now, ownerNotified: false }));
  if (added.length === 0 && state.refunded.yen === order.refunded.yen) return undefined;
  return { ...order, refunded: state.refunded, refundFailures: [...order.refundFailures, ...added] };
}

/** The failed refunds of the order the owner has not resolved yet. */
export function unresolvedRefundFailures(order: Order): readonly RefundFailure[] {
  return order.refundFailures.filter((failure) => failure.resolvedAt === undefined);
}

/** The order once the owner was told of the failed refund `refundId`; undefined if they were already. */
export function notifyRefundFailure(order: Order, refundId: string): Order | undefined {
  const failure = order.refundFailures.find((candidate) => candidate.refundId === refundId);
  if (!failure || failure.ownerNotified) return undefined;
  return {
    ...order,
    refundFailures: order.refundFailures.map((candidate) =>
      candidate === failure ? { ...candidate, ownerNotified: true } : candidate,
    ),
  };
}

/**
 * The order once the customer has had back the amount of every failed
 * refund, at `now`: the owner refunded them another way, or the order's
 * cancellation refunded it all again. Undefined if none was left to resolve.
 */
export function resolveRefundFailures(order: Order, now: Date): Order | undefined {
  if (unresolvedRefundFailures(order).length === 0) return undefined;
  return {
    ...order,
    refundFailures: order.refundFailures.map((failure) => (failure.resolvedAt ? failure : { ...failure, resolvedAt: now })),
  };
}

/** Crockford's base32: digits and letters, without I, L, O and U, which read like 1, 1, 0 and V. */
const ORDER_NUMBER_LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Japan's offset from UTC; it has no daylight saving time. */
const JAPAN_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * A new order number: the time `now` in Japan to the second (yyyyMMddHHmmss),
 * a hyphen, and 4 random letters or digits, e.g. 20261028153012-7KQ3. Order
 * numbers sort by when the orders were placed, and are short enough to read
 * out on the phone. Two orders in the same second share the time; the
 * letters tell them apart (and adding an order whose number is taken fails).
 */
export function newOrderNumber(now: Date): string {
  const time = new Date(now.getTime() + JAPAN_OFFSET_MS).toISOString().replace(/\D/g, '').slice(0, 14);
  const letters = [...crypto.getRandomValues(new Uint8Array(4))]
    .map((byte) => ORDER_NUMBER_LETTERS[byte % ORDER_NUMBER_LETTERS.length])
    .join('');
  return `${time}-${letters}`;
}

export interface OrderRepository {
  /** The order with the number `id`; undefined if there is none. */
  byId(id: string): Promise<Order | undefined>;
  /** Every order, the most recently placed first. */
  latestFirst(): Promise<Order[]>;
  /** Adds to `unit` the write of a new order; the unit's commit is a conflict if an order already has its number. */
  addIn(unit: UnitOfWork, order: Order): void;
  /**
   * Adds to `unit` the write of `order`, changed from the stored version
   * `order.version`, as the next version; the unit's commit is a conflict if
   * the stored order is no longer at that version.
   */
  updateIn(unit: UnitOfWork, order: Order): void;
  /**
   * Stores `order`, changed from the stored version `order.version`, as the
   * next version, and returns it as stored; 'stale' (and nothing stored) if
   * the stored order is no longer at that version.
   */
  update(order: Order): Promise<Order | 'stale'>;
}
