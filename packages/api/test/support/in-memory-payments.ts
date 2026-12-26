import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Customer, RefundFailureReason } from '../../src/ordering/domain/order';
import { yen } from '../../src/shared-kernel/money';
import type { CheckoutSessionRequest, PaymentEvent, Payments, RefundInFull } from '../../src/ordering/domain/payments';

/** Where the in-memory payment pages would be. */
export const PAYMENTS_ORIGIN = 'https://checkout.test';

/** A checkout session the API asked for: what it asked, and what became of the session. */
export type RecordedSession = {
  id: string;
  url: string;
  request: CheckoutSessionRequest;
  /** Open until the customer pays it (`complete`) or the API expires it. */
  status: 'open' | 'complete' | 'expired';
  /** The refunds of its payment, oldest first. */
  refunds: RecordedRefund[];
};

/** A refund of a session's payment, in yen. */
export type RecordedRefund = {
  id: string;
  amount: number;
  status: 'pending' | 'succeeded' | 'failed';
  reason?: RefundFailureReason;
  /** The order the store's refund names; undefined for one the owner made on the dashboard. */
  orderId?: string;
};

/**
 * What the service does with a request of the store's to refund what is left
 * of a payment: refunds it at once (`succeeds`), or pending (`pends`); refuses
 * it, refunding nothing (`refuses`); refunds it at once but the answer is
 * lost (`times_out`); or fails before refunding anything (`is_down`).
 */
export type RefundBehaviour = 'succeeds' | 'pends' | 'refuses' | 'times_out' | 'is_down';

/**
 * What the in-memory payment service reports to the API's webhook: the
 * domain's payment events themselves, as JSON, signed with its webhook secret.
 */
export type PaymentServiceEvent = PaymentEvent;

/** The customer who pays, unless a test says otherwise: what they enter on the payment page. */
export const TEST_CUSTOMER: Customer = {
  email: 'hanako@example.com',
  phone: '+819012345678',
  shippingAddress: {
    name: '山田 花子',
    postalCode: '150-0001',
    prefecture: '東京都',
    city: '渋谷区',
    line1: '神宮前1-2-3',
    line2: 'ジュエリービル 401',
  },
};

const WEBHOOK_SECRET = 'test-webhook-secret';
const SIGNATURE_HEADER = 'stripe-signature';

export type InMemoryPayments = Payments & {
  /** Every session the API created, oldest first. */
  readonly sessions: RecordedSession[];
  /** The payment service fails the next request to create a session, as when Stripe is down. */
  failNextCreate(): void;
  /** The payment service fails the next request to expire a session. */
  failNextExpire(): void;
  /** The customer pays the session `id` on its payment page; the service does not report it (yet). */
  complete(id: string): void;
  /** The customer pays the session `id` on its payment page: what the service then reports. */
  pay(id: string, customer?: Customer): PaymentServiceEvent;
  /** The session `id` expires on the service, unpaid: what the service then reports. */
  expire(id: string): PaymentServiceEvent;
  /**
   * Some of the session `id`'s payment is refunded (say, by the owner on the
   * service's dashboard), `refundedSoFar` yen in all: what the service then
   * reports. The report only: the session's refunds stay as they are.
   */
  refund(id: string, refundedSoFar: number): PaymentServiceEvent;
  /** The owner refunds `amount` yen of the session `id`'s payment on the dashboard: what the service then reports. */
  refundOnDashboard(id: string, amount: number): PaymentServiceEvent;
  /** How the service answers the store's next requests to refund, in turn; any after them succeed. */
  nextRefunds(...behaviours: RefundBehaviour[]): void;
  /** The session `id`'s pending refunds succeed: what the service then reports. */
  settleRefunds(id: string): PaymentServiceEvent;
  /**
   * A refund of the session `id`'s payment (its last, unless `refundId`)
   * fails, for `reason` (by default, the card was cancelled): what the service then reports.
   */
  failRefund(id: string, failure?: { refundId?: string; reason?: RefundFailureReason }): PaymentServiceEvent;
  /** The payment service fails the next request for a payment's refunds. */
  failNextRefundState(): void;
  /** The request body and headers delivering `event` to the webhook, signed as the service signs them. */
  signed(event: PaymentServiceEvent): { body: string; headers: Record<string, string> };
};

/** The Payments tests use: it records the sessions the API creates and never charges anyone. */
export function createInMemoryPayments(): InMemoryPayments {
  const sessions: RecordedSession[] = [];
  const failNext = { create: false, expire: false, refundState: false };
  const refundBehaviours: RefundBehaviour[] = [];
  let events = 0;
  const eventId = () => `evt_test_${(events += 1)}`;
  let refunds = 0;
  const refundId = () => `re_test_${(refunds += 1)}`;
  const refunded = (paid: RecordedSession) =>
    paid.refunds.filter((refund) => refund.status !== 'failed').reduce((sum, refund) => sum + refund.amount, 0);
  const refundedEvent = (paid: RecordedSession): PaymentServiceEvent => ({
    type: 'payment_refunded',
    id: eventId(),
    orderId: paid.request.orderId,
    refunded: yen(refunded(paid)),
  });
  const session = (id: string) => {
    const found = sessions.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`No checkout session ${id}`);
    return found;
  };

  return {
    sessions,
    async createCheckoutSession(request) {
      if (failNext.create) {
        failNext.create = false;
        throw new Error('The payment service is unavailable');
      }
      const id = `cs_test_${sessions.length + 1}`;
      const created: RecordedSession = { id, url: `${PAYMENTS_ORIGIN}/pay/${id}`, request, status: 'open', refunds: [] };
      sessions.push(created);
      return { id, url: created.url };
    },
    async expireCheckoutSession(id) {
      if (failNext.expire) {
        failNext.expire = false;
        throw new Error('The payment service is unavailable');
      }
      const expiring = session(id);
      if (expiring.status === 'complete') return 'completed';
      expiring.status = 'expired';
      return 'expired';
    },
    // As the Stripe adapter does: the refunds are read first, and only what is left is refunded.
    async refundInFull({ checkoutSessionId, orderId, total }) {
      const paid = session(checkoutSessionId);
      const known = refundInFullOf(paid.refunds, total.yen);
      if (known) return known;
      const behaviour = refundBehaviours.shift() ?? 'succeeds';
      if (behaviour === 'is_down') return 'processing';
      const left = amountPaid(paid.request) - refunded(paid);
      if (behaviour === 'refuses' || left <= 0) return refundInFullOf(paid.refunds, total.yen) ?? 'refused';
      paid.refunds.push({ id: refundId(), amount: left, status: behaviour === 'pends' ? 'pending' : 'succeeded', orderId });
      if (behaviour === 'times_out') return 'processing';
      // A refund was made, so it is never refused.
      return refundInFullOf(paid.refunds, total.yen) ?? 'processing';
    },
    async refundState({ checkoutSessionId }) {
      if (failNext.refundState) {
        failNext.refundState = false;
        throw new Error('The payment service is unavailable');
      }
      const paid = session(checkoutSessionId);
      return {
        refunded: yen(refunded(paid)),
        failed: paid.refunds
          .filter((refund) => refund.status === 'failed')
          .map((refund) => ({ refundId: refund.id, amount: yen(refund.amount), reason: refund.reason ?? 'unknown' })),
      };
    },
    failNextCreate() {
      failNext.create = true;
    },
    failNextRefundState() {
      failNext.refundState = true;
    },
    nextRefunds(...behaviours) {
      refundBehaviours.push(...behaviours);
    },
    refundOnDashboard(id, amount) {
      const paid = session(id);
      paid.refunds.push({ id: refundId(), amount, status: 'succeeded' });
      return refundedEvent(paid);
    },
    settleRefunds(id) {
      const paid = session(id);
      for (const refund of paid.refunds) if (refund.status === 'pending') refund.status = 'succeeded';
      return refundedEvent(paid);
    },
    failRefund(id, { refundId: which, reason = 'expired_or_canceled_card' } = {}) {
      const paid = session(id);
      const failed = which ? paid.refunds.find((refund) => refund.id === which) : paid.refunds.at(-1);
      if (!failed) throw new Error(`Session ${id} has no refund ${which ?? ''}`);
      failed.status = 'failed';
      failed.reason = reason;
      return { type: 'refund_failed', id: eventId(), orderId: paid.request.orderId };
    },
    failNextExpire() {
      failNext.expire = true;
    },
    complete(id) {
      session(id).status = 'complete';
    },
    pay(id, customer = TEST_CUSTOMER) {
      const paid = session(id);
      paid.status = 'complete';
      return { type: 'checkout_completed', id: eventId(), orderId: paid.request.orderId, sessionId: id, customer };
    },
    expire(id) {
      const expired = session(id);
      expired.status = 'expired';
      return { type: 'checkout_expired', id: eventId(), orderId: expired.request.orderId, sessionId: id };
    },
    refund(id, refundedSoFar) {
      return { type: 'payment_refunded', id: eventId(), orderId: session(id).request.orderId, refunded: yen(refundedSoFar) };
    },
    signed(event) {
      const body = JSON.stringify(event);
      return { body, headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signature(body) } };
    },
    async verifyEvent(payload, headers) {
      const signed = headers.get(SIGNATURE_HEADER);
      if (!signed) return 'unsigned';
      const sent = Buffer.from(signed);
      const expected = Buffer.from(signature(payload));
      if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return 'invalid';
      return JSON.parse(payload) as PaymentEvent;
    },
  };
}

/** What the customer paid on the session's payment page: its lines and shipping, in yen. */
function amountPaid(request: CheckoutSessionRequest): number {
  return request.lines.reduce((sum, line) => sum + line.unitPrice.yen * line.quantity, 0) + request.shippingFee.yen;
}

/** As the Stripe adapter judges refunding in full by a payment's refunds. */
function refundInFullOf(refunds: readonly RecordedRefund[], total: number): RefundInFull | undefined {
  const succeeded = refunds.filter((refund) => refund.status === 'succeeded').reduce((sum, refund) => sum + refund.amount, 0);
  if (succeeded >= total) return 'fully_refunded';
  if (refunds.some((refund) => refund.status === 'pending')) return 'processing';
  return undefined;
}

function signature(payload: string): string {
  return createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');
}
