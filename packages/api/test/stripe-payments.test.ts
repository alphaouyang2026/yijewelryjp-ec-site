import Stripe from 'stripe';
import { describe, expect, test } from 'vitest';
import { stripePayments } from '../src/ordering/infrastructure/stripe-payments';

/** The webhook endpoint's signing secret, which Stripe signs the events with. */
const WEBHOOK_SECRET = 'whsec_test';

/**
 * The Stripe adapter, with Stripe's API stood in for by a fetch that answers
 * from `charges` (by charge ID) and records what was asked (`requests`).
 */
function stripeStandIn(charges: Record<string, { metadata: Record<string, string> }> = {}) {
  const requests: string[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    requests.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    const charge = /^\/v1\/charges\/([^/]+)$/.exec(url.pathname)?.[1];
    if (charge && charges[charge]) {
      return Response.json({ id: charge, object: 'charge', ...charges[charge] });
    }
    return Response.json({ error: { type: 'invalid_request_error', message: 'No such object' } }, { status: 404 });
  };
  const payments = stripePayments('sk_test_standin', WEBHOOK_SECRET, Stripe.createFetchHttpClient(fetchFn));
  return { payments, requests };
}

/** A `refund.failed` event for refund `re_1` of charge `ch_1`, its metadata `metadata`: its body and headers, signed. */
async function signedRefundFailedEvent(metadata: Record<string, string>) {
  const payload = JSON.stringify({
    id: 'evt_refund_failed',
    object: 'event',
    type: 'refund.failed',
    data: {
      object: {
        id: 're_1',
        object: 'refund',
        amount: 9_800,
        charge: 'ch_1',
        currency: 'jpy',
        failure_reason: 'expired_or_canceled_card',
        metadata,
        status: 'failed',
      },
    },
  });
  const signature = await new Stripe('sk_test_standin').webhooks.generateTestHeaderStringAsync({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return { payload, headers: new Headers({ 'stripe-signature': signature }) };
}

describe('Stripe reports a refund failed: the adapter finds its order', () => {
  test("a refund the store made: by the refund's metadata, without asking Stripe", async () => {
    const { payments, requests } = stripeStandIn();
    const { payload, headers } = await signedRefundFailedEvent({ orderId: '20261101100000-ABCD' });

    expect(await payments.verifyEvent(payload, headers)).toEqual({
      type: 'refund_failed',
      id: 'evt_refund_failed',
      orderId: '20261101100000-ABCD',
    });
    expect(requests).toEqual([]);
  });

  test("a refund the owner made on Stripe's dashboard (no metadata): by its charge's metadata", async () => {
    const { payments, requests } = stripeStandIn({ ch_1: { metadata: { orderId: '20261101100000-ABCD' } } });
    const { payload, headers } = await signedRefundFailedEvent({});

    expect(await payments.verifyEvent(payload, headers)).toEqual({
      type: 'refund_failed',
      id: 'evt_refund_failed',
      orderId: '20261101100000-ABCD',
    });
    expect(requests).toEqual(['GET /v1/charges/ch_1']);
  });

  test("neither the refund nor its charge names an order (not the store's payment): another event", async () => {
    const { payments } = stripeStandIn({ ch_1: { metadata: {} } });
    const { payload, headers } = await signedRefundFailedEvent({});

    expect(await payments.verifyEvent(payload, headers)).toEqual({ type: 'other', id: 'evt_refund_failed' });
  });

  test('not signed with the webhook secret: invalid, and Stripe is not asked', async () => {
    const { payments, requests } = stripeStandIn({ ch_1: { metadata: { orderId: '20261101100000-ABCD' } } });
    const { payload } = await signedRefundFailedEvent({});
    const forged = await new Stripe('sk_test_standin').webhooks.generateTestHeaderStringAsync({
      payload,
      secret: 'whsec_someone_else',
    });

    expect(await payments.verifyEvent(payload, new Headers({ 'stripe-signature': forged }))).toBe('invalid');
    expect(requests).toEqual([]);
  });
});
