import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import type { Locale } from '../../shared-kernel/locale';
import type { Logger } from '../../shared-kernel/logger';
import { yen, type Money } from '../../shared-kernel/money';
import { REFUND_FAILURE_REASONS, type Customer, type RefundFailureReason } from '../domain/order';
import type { CheckoutSessionRequest, PaymentEvent, Payments, RefundInFull } from '../domain/payments';

/** The shipping charge's name on the payment page, in its locale. */
const SHIPPING_NAMES: Record<Locale, { fee: string; free: string }> = {
  ja: { fee: '送料', free: '送料無料' },
  zh: { fee: '运费', free: '免运费' },
  en: { fee: 'Shipping', free: 'Free shipping' },
};

/**
 * Payments on Stripe Checkout, with the account's secret key: test mode on
 * staging, live on production. Each payment page is a hosted Checkout
 * Session in yen, its lines given as inline price data (the catalog lives
 * only in the store's table, not in Stripe Products), with one fixed shipping
 * option, shipping to Japan only, and the customer's phone number. The
 * session's metadata and client reference carry the order number, which the
 * session's events report back, and so does its payment's metadata, which
 * Stripe copies onto the payment's charge, whose refunds' events report it.
 * Refunds the store makes carry the order number in their own metadata too.
 * Events come to the webhook signed with the webhook endpoint's signing
 * secret, `webhookSecret`. Requests go out through `httpClient` if given
 * (tests stand in for Stripe's API with it), else Node's own.
 */
export function stripePayments({
  secretKey,
  webhookSecret,
  logger,
  httpClient,
}: {
  secretKey: string;
  webhookSecret: string;
  logger: Logger;
  httpClient?: Stripe.HttpClient;
}): Payments {
  const stripe = new Stripe(secretKey, httpClient ? { httpClient } : undefined);

  return {
    async createCheckoutSession(request) {
      const session = await stripe.checkout.sessions.create(sessionParams(request), {
        // Retrying the same order's request never creates a second page.
        idempotencyKey: `checkout-${request.orderId}`,
      });
      if (!session.url) throw new Error(`Stripe created checkout session ${session.id} without a URL`);
      return { id: session.id, url: session.url };
    },

    async expireCheckoutSession(id) {
      try {
        await stripe.checkout.sessions.expire(id);
        return 'expired';
      } catch (error) {
        // Only an open session can be expired: one that is no longer open was paid, or has expired.
        const { status } = await stripe.checkout.sessions.retrieve(id);
        if (status === 'complete') return 'completed';
        if (status === 'expired') return 'expired';
        throw error;
      }
    },

    // The refunds are read first, every time: so asking again (say, after an
    // answer was lost) never refunds twice, and each attempt can use a new
    // idempotency key. Stripe answers a key used again with its first answer,
    // even a 500, for at least 24 hours (docs/designs/15-cancel-orders-and-refunds.md).
    async refundInFull({ checkoutSessionId, orderId, total }) {
      try {
        const paymentIntent = await paymentIntentOf(stripe, checkoutSessionId);
        const known = refundInFullOf(await refundsOf(stripe, paymentIntent), total);
        if (known) return known;
        let refund: Stripe.Refund;
        try {
          // Without an amount, Stripe refunds all that is left of the payment, and refuses once nothing is.
          refund = await stripe.refunds.create(
            { payment_intent: paymentIntent, metadata: { orderId } },
            { idempotencyKey: `refund-${orderId}-${randomUUID()}` },
          );
        } catch (error) {
          if (isMisconfigured(error)) throw error;
          // Refused, the request made nothing; but another may have refunded meanwhile.
          if (isRefusal(error)) return refundInFullOf(await refundsOf(stripe, paymentIntent), total) ?? 'refused';
          // The answer was lost, or Stripe failed: the refund may or may not exist; the next attempt reads it.
          logger.warn('refund_outcome_unknown', { orderId, error });
          return 'processing';
        }
        // A refund was made, so it is never refused. The refunds are read
        // anew: another (say, on Stripe's dashboard) may have been made
        // meanwhile, and refunded part of what this one did not.
        const refunds = await refundsOf(stripe, paymentIntent);
        const now = refunds.some(({ id }) => id === refund.id) ? refunds : [...refunds, refund];
        return refundInFullOf(now, total) ?? 'processing';
      } catch (error) {
        // Stripe could not be asked how the refunds stand: the next attempt reads them.
        if (!isUnavailable(error)) throw error;
        logger.warn('refunds_unreadable', { orderId, error });
        return 'processing';
      }
    },

    async refundState({ checkoutSessionId }) {
      const refunds = await refundsOf(stripe, await paymentIntentOf(stripe, checkoutSessionId));
      return {
        refunded: yen(sum(refunds.filter((refund) => refund.status !== 'failed' && refund.status !== 'canceled'))),
        failed: refunds
          .filter((refund) => refund.status === 'failed')
          .map((refund) => ({ refundId: refund.id, amount: yen(refund.amount), reason: failureReasonOf(refund) })),
      };
    },

    async verifyEvent(payload, headers) {
      const signature = headers.get('stripe-signature');
      if (!signature) return 'unsigned';
      if (!webhookSecret) return 'invalid';
      let event: Stripe.Event;
      try {
        event = await stripe.webhooks.constructEventAsync(payload, signature, webhookSecret);
      } catch {
        return 'invalid';
      }
      if (event.type === 'refund.failed') return refundFailedEvent(stripe, event);
      return paymentEventOf(event, logger);
    },
  };
}

/** The payment (PaymentIntent) of the checkout session `id`, which must be paid. */
async function paymentIntentOf(stripe: Stripe, id: string): Promise<string> {
  const session = await stripe.checkout.sessions.retrieve(id);
  const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) throw new Error(`Checkout session ${id} has no payment`);
  if (session.currency !== 'jpy') throw new Error(`Checkout session ${id} is not in yen`);
  return paymentIntent;
}

/** Every refund of the payment `paymentIntent`, whatever its status. */
async function refundsOf(stripe: Stripe, paymentIntent: string): Promise<Stripe.Refund[]> {
  const refunds: Stripe.Refund[] = [];
  for await (const refund of stripe.refunds.list({ payment_intent: paymentIntent, limit: 100 })) refunds.push(refund);
  return refunds;
}

/**
 * How refunding in full stands by `refunds`: refunded in full once those
 * that succeeded make up `total`, processing while one is pending or waits on
 * the customer; undefined otherwise (another refund is needed, or none can be).
 */
function refundInFullOf(refunds: readonly Stripe.Refund[], total: Money): RefundInFull | undefined {
  if (sum(refunds.filter((refund) => refund.status === 'succeeded')) >= total.yen) return 'fully_refunded';
  if (refunds.some((refund) => refund.status === 'pending' || refund.status === 'requires_action')) return 'processing';
  return undefined;
}

/** The refunds' amount in all, in yen (which has no minor unit). */
function sum(refunds: readonly Stripe.Refund[]): number {
  return refunds.reduce((total, refund) => total + refund.amount, 0);
}

function failureReasonOf(refund: Stripe.Refund): RefundFailureReason {
  return REFUND_FAILURE_REASONS.find((reason) => reason === refund.failure_reason) ?? 'unknown';
}

/** Whether Stripe refused the request for good (say, nothing is left to refund): it made nothing. */
function isRefusal(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError || error instanceof Stripe.errors.StripeCardError
  );
}

/** Whether Stripe could not answer for now (unreachable, failing or limiting the rate): asking later may. */
function isUnavailable(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeConnectionError ||
    error instanceof Stripe.errors.StripeAPIError ||
    error instanceof Stripe.errors.StripeRateLimitError
  );
}

/** Whether the request failed for the store's own key, which asking again does not mend. */
function isMisconfigured(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeAuthenticationError || error instanceof Stripe.errors.StripePermissionError
  );
}

/**
 * A refund failed: its order is the one its metadata names (refunds the
 * store makes), or else the one its charge's does (refunds the owner makes
 * on Stripe's dashboard; Stripe copied the payment's metadata onto the charge).
 */
async function refundFailedEvent(stripe: Stripe, event: Stripe.RefundFailedEvent): Promise<PaymentEvent> {
  const refund = event.data.object;
  let orderId = refund.metadata?.orderId;
  if (!orderId && refund.charge) {
    const charge = typeof refund.charge === 'string' ? await stripe.charges.retrieve(refund.charge) : refund.charge;
    orderId = charge.metadata.orderId;
  }
  if (!orderId) return { type: 'other', id: event.id };
  return { type: 'refund_failed', id: event.id, orderId };
}

/** What a Stripe event reports, as a payment event: the checkout sessions' completions and expiries, and refunds. */
function paymentEventOf(event: Stripe.Event, logger: Logger): PaymentEvent {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      const orderId = session.metadata?.orderId;
      // Cards (and the wallets, Apple Pay and Google Pay) are paid when the session completes.
      if (!orderId || session.payment_status !== 'paid') {
        logger.warn('checkout_session_not_a_paid_order', { paymentEventId: event.id, sessionId: session.id });
        return { type: 'other', id: event.id };
      }
      return {
        type: 'checkout_completed',
        id: event.id,
        orderId,
        sessionId: session.id,
        customer: customerOf(session),
      };
    }
    case 'checkout.session.expired': {
      const session = event.data.object;
      const orderId = session.metadata?.orderId;
      if (!orderId) return { type: 'other', id: event.id };
      return { type: 'checkout_expired', id: event.id, orderId, sessionId: session.id };
    }
    case 'charge.refunded': {
      // Sent for each refund, in part or in full. Stripe copied the payment's metadata onto the charge when it was made.
      const charge = event.data.object;
      const orderId = charge.metadata.orderId;
      if (!orderId) return { type: 'other', id: event.id };
      // All that has been refunded of the charge so far, in yen (which has no minor unit).
      return { type: 'payment_refunded', id: event.id, orderId, refunded: yen(charge.amount_refunded) };
    }
    default:
      return { type: 'other', id: event.id };
  }
}

/**
 * The customer's details as they gave them on the payment page, which
 * requires the email address, the phone number and a shipping address in Japan.
 */
function customerOf(session: Stripe.Checkout.Session): Customer {
  const email = session.customer_details?.email;
  const shipping = session.collected_information?.shipping_details;
  if (!email || !shipping) throw new Error(`Checkout session ${session.id} has no email address or shipping address`);
  const { address } = shipping;
  return {
    email,
    phone: session.customer_details?.phone ?? undefined,
    shippingAddress: {
      name: shipping.name,
      postalCode: address.postal_code ?? '',
      prefecture: address.state ?? '',
      city: address.city ?? '',
      line1: address.line1 ?? '',
      line2: address.line2 || undefined,
    },
  };
}

function sessionParams(request: CheckoutSessionRequest): Stripe.Checkout.SessionCreateParams {
  const shippingName = SHIPPING_NAMES[request.locale];
  return {
    mode: 'payment',
    // Cards, with Apple Pay and Google Pay (card wallets): paid at once. Not
    // methods paid later (konbini, bank transfer), which a 31-minute page cannot wait for.
    allowed_payment_method_types: ['card'],
    currency: 'jpy',
    locale: request.locale,
    line_items: request.lines.map((line) => ({
      quantity: line.quantity,
      price_data: {
        currency: 'jpy',
        // Yen has no minor unit: the amount is in yen.
        unit_amount: line.unitPrice.yen,
        // Prices are tax-inclusive (総額表示).
        tax_behavior: 'inclusive',
        product_data: { name: line.name, description: line.variantLabel },
      },
    })),
    shipping_options: [
      {
        shipping_rate_data: {
          type: 'fixed_amount',
          display_name: request.shippingFee.yen === 0 ? shippingName.free : shippingName.fee,
          fixed_amount: { amount: request.shippingFee.yen, currency: 'jpy' },
          tax_behavior: 'inclusive',
        },
      },
    ],
    shipping_address_collection: { allowed_countries: ['JP'] },
    phone_number_collection: { enabled: true },
    expires_at: Math.floor(request.expiresAt.getTime() / 1000),
    success_url: request.successUrl,
    cancel_url: request.cancelUrl,
    client_reference_id: request.orderId,
    metadata: { orderId: request.orderId },
    payment_intent_data: { metadata: { orderId: request.orderId } },
  };
}
