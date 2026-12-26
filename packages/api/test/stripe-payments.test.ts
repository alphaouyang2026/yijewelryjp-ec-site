import Stripe from 'stripe';
import { describe, expect, test } from 'vitest';
import { stripePayments } from '../src/ordering/infrastructure/stripe-payments';
import { yen } from '../src/shared-kernel/money';
import { createInMemoryLogger } from './support/in-memory-logger';

/** The webhook endpoint's signing secret, which Stripe signs the events with. */
const WEBHOOK_SECRET = 'whsec_test';

type StandInRefund = { id: string; amount: number; status: 'succeeded' | 'pending' | 'failed' };

/**
 * The Stripe adapter, with Stripe's API stood in for by a fetch that records
 * what was asked (`requests`) and answers: the checkout session `cs_1`, paid
 * by `pi_1` in yen; its refunds each time they are listed, from
 * `refundLists` in turn (the last one again after); the refund it makes
 * (`made`), or a refusal; the `charges` by ID; and a 500 for each of `failing`.
 */
function stripeStandIn({
  charges = {},
  refundLists = [[]],
  made = 'refused',
  failing = [],
}: {
  charges?: Record<string, { metadata: Record<string, string> }>;
  refundLists?: StandInRefund[][];
  made?: StandInRefund | 'refused';
  failing?: string[];
} = {}) {
  const requests: string[] = [];
  const lists = [...refundLists];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const request = `${init?.method ?? 'GET'} ${url.pathname}`;
    requests.push(request);
    if (failing.includes(request)) {
      return Response.json({ error: { type: 'api_error', message: 'Stripe failed' } }, { status: 500 });
    }
    if (request === 'GET /v1/checkout/sessions/cs_1') {
      return Response.json({ id: 'cs_1', object: 'checkout.session', payment_intent: 'pi_1', currency: 'jpy' });
    }
    if (request === 'GET /v1/refunds') {
      const data = (lists.length > 1 ? lists.shift() : lists[0]) ?? [];
      return Response.json({ object: 'list', url: '/v1/refunds', has_more: false, data: data.map(refundOf) });
    }
    if (request === 'POST /v1/refunds') {
      if (made === 'refused') {
        const error = { type: 'invalid_request_error', message: 'Charge ch_1 has already been refunded.' };
        return Response.json({ error }, { status: 400 });
      }
      return Response.json(refundOf(made));
    }
    const charge = /^\/v1\/charges\/([^/]+)$/.exec(url.pathname)?.[1];
    if (charge && charges[charge]) {
      return Response.json({ id: charge, object: 'charge', ...charges[charge] });
    }
    return Response.json({ error: { type: 'invalid_request_error', message: 'No such object' } }, { status: 404 });
  };
  const payments = stripePayments({
    secretKey: 'sk_test_standin',
    webhookSecret: WEBHOOK_SECRET,
    logger: createInMemoryLogger(),
    httpClient: Stripe.createFetchHttpClient(fetchFn),
  });
  return { payments, requests };
}

function refundOf(refund: StandInRefund) {
  return { object: 'refund', currency: 'jpy', payment_intent: 'pi_1', metadata: {}, ...refund };
}

/**
 * A `refund.failed` event for refund `re_1` of charge `ch_1`, its metadata
 * `metadata`: its body and headers, signed with `secret` (the webhook's, unless given).
 */
async function signedRefundFailedEvent(metadata: Record<string, string>, secret = WEBHOOK_SECRET) {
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
    secret,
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
    const { payments, requests } = stripeStandIn({ charges: { ch_1: { metadata: { orderId: '20261101100000-ABCD' } } } });
    const { payload, headers } = await signedRefundFailedEvent({});

    expect(await payments.verifyEvent(payload, headers)).toEqual({
      type: 'refund_failed',
      id: 'evt_refund_failed',
      orderId: '20261101100000-ABCD',
    });
    expect(requests).toEqual(['GET /v1/charges/ch_1']);
  });

  test("neither the refund nor its charge names an order (not the store's payment): another event", async () => {
    const { payments } = stripeStandIn({ charges: { ch_1: { metadata: {} } } });
    const { payload, headers } = await signedRefundFailedEvent({});

    expect(await payments.verifyEvent(payload, headers)).toEqual({ type: 'other', id: 'evt_refund_failed' });
  });

  test('not signed with the webhook secret: invalid, and Stripe is not asked', async () => {
    const { payments, requests } = stripeStandIn({ charges: { ch_1: { metadata: { orderId: '20261101100000-ABCD' } } } });
    const { payload, headers } = await signedRefundFailedEvent({}, 'whsec_someone_else');

    expect(await payments.verifyEvent(payload, headers)).toBe('invalid');
    expect(await payments.verifyEvent(payload, new Headers())).toBe('unsigned');
    expect(requests).toEqual([]);
  });
});

describe('the store refunds an order in full on Stripe', () => {
  const request = { checkoutSessionId: 'cs_1', orderId: '20261101100000-ABCD', total: yen(9_800) };

  test('another refund came between (say, part refunded on the dashboard): refunded in full, not refused', async () => {
    const { payments } = stripeStandIn({
      refundLists: [
        [],
        [
          { id: 're_dashboard', amount: 3_000, status: 'succeeded' },
          { id: 're_store', amount: 6_800, status: 'succeeded' },
        ],
      ],
      made: { id: 're_store', amount: 6_800, status: 'succeeded' },
    });

    expect(await payments.refundInFull(request)).toBe('fully_refunded');
  });

  test('a refund made that does not make up the total: still processing, never refused', async () => {
    const { payments } = stripeStandIn({
      refundLists: [[], [{ id: 're_store', amount: 6_800, status: 'succeeded' }]],
      made: { id: 're_store', amount: 6_800, status: 'succeeded' },
    });

    expect(await payments.refundInFull(request)).toBe('processing');
  });

  test('Stripe refuses, and no refund succeeded or is under way: refused', async () => {
    const { payments, requests } = stripeStandIn({ made: 'refused' });

    expect(await payments.refundInFull(request)).toBe('refused');
    expect(requests.filter((asked) => asked === 'POST /v1/refunds')).toHaveLength(1);
  });

  test('Stripe fails while the refunds are read: processing, and no refund is made', async () => {
    const { payments, requests } = stripeStandIn({ failing: ['GET /v1/refunds'] });

    expect(await payments.refundInFull(request)).toBe('processing');
    expect(requests).not.toContain('POST /v1/refunds');
  });
});
