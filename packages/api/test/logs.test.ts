import { assert, beforeEach, describe, expect, test } from 'vitest';
import { consoleLogger } from '../src/platform/console-logger';
import { adminActions } from './support/admin-orders';
import { createInMemoryLogger } from './support/in-memory-logger';
import { TEST_CUSTOMER } from './support/in-memory-payments';
import { checkedOut, deliver, fill, checkout } from './support/shopping';
import { TEST_OWNER_NOTIFICATION_EMAIL, useTestApi } from './support/test-api';

const RING = [{ slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', onHandStock: 3 }] }];

describe('the log tells what happened to an order, by its number', () => {
  const api = useTestApi();
  const { paidOrder, adminOrder, cancel, ship, resolve } = adminActions(api);

  beforeEach(() => api.seed.catalog.products(RING));

  test('placed, paid and shipped, with each email', async () => {
    const { order } = await paidOrder();
    const owner = await api.owner();
    await ship(owner, order, (await adminOrder(owner, order)).version);

    expect(api.logger.eventsOf(order)).toEqual([
      'order_placed',
      'order_paid',
      'order_email_sent',
      'order_email_sent',
      'order_shipped',
      'order_email_sent',
    ]);
    expect(api.logger.fieldsOf('order_email_sent').map(({ email }) => email)).toEqual([
      'order_confirmation',
      'new_order_notice',
      'shipping_notice',
    ]);
    expect(api.logger.lines.every(({ level }) => level === 'INFO')).toBe(true);
  });

  test('cancelled, then its refund failed, and the owner resolved it', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    await cancel(owner, order, (await adminOrder(owner, order)).version);
    await deliver(api, api.payments.failRefund(session.id));
    await resolve(owner, order, (await adminOrder(owner, order)).version);

    expect(api.logger.eventsOf(order).slice(4)).toEqual([
      'order_cancellation_started',
      'order_cancelled',
      'order_email_sent',
      'order_refund_recorded',
      'order_refund_failed',
      'order_email_sent',
      'order_refund_failures_resolved',
    ]);
    expect(api.logger.fieldsOf('order_refund_failed')).toEqual([
      { orderId: order, refundId: session.refunds[0]?.id, amountYen: session.refunds[0]?.amount, reason: 'expired_or_canceled_card' },
    ]);
  });

  test('a refund the payment service refuses', async () => {
    const { order } = await paidOrder();
    const owner = await api.owner();
    api.payments.nextRefunds('refuses');
    await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(api.logger.eventsOf(order).slice(4)).toEqual(['order_cancellation_started', 'order_refund_refused']);
  });

  test('part of it refunded on the dashboard', async () => {
    const { order, session } = await paidOrder();
    await deliver(api, api.payments.refundOnDashboard(session.id, 500));

    expect(api.logger.fieldsOf('order_refund_recorded')).toEqual([{ orderId: order, refundedYen: 500 }]);
  });

  test('expired, and why', async () => {
    const left = await checkedOut(api);
    await left.client.api.checkout.orders[':orderId'].cancel.$post({
      param: { orderId: left.order },
      json: { token: left.token },
    });
    const abandoned = await checkedOut(api);
    await deliver(api, api.payments.expire(abandoned.session.id));
    const client = api.client();
    await fill(client, ['moon-ring', 'moon-ring-9', 1]);
    api.payments.failNextCreate();
    await checkout(client);

    expect(api.logger.fieldsOf('order_expired')).toEqual([
      { orderId: left.order, why: 'customer_cancelled' },
      { orderId: abandoned.order, why: 'payment_page_expired' },
      { orderId: expect.any(String), why: 'payment_page_failed' },
    ]);
    expect(api.logger.fieldsOf('payment_page_failed')).toHaveLength(1);
  });

  test('never the customer’s name, address, phone or email, nor the checkout token', async () => {
    const shipped = await paidOrder();
    const cancelled = await paidOrder();
    const owner = await api.owner();
    // Every email fails once, naming its recipient, as SES does in its sandbox.
    for (const { order } of [shipped, cancelled]) {
      api.mailer.failNextSend();
      const { version } = await adminOrder(owner, order);
      await (order === shipped.order ? ship(owner, order, version) : cancel(owner, order, version));
    }
    const third = await checkedOut(api);
    api.mailer.failNextSend({ to: TEST_CUSTOMER.email });
    await deliver(api, api.payments.pay(third.session.id));
    await deliver(api, api.payments.failRefund(cancelled.session.id));

    const log = JSON.stringify(api.logger.lines);
    expect(api.logger.fieldsOf('order_email_failed')).toHaveLength(3);
    const { email, phone, shippingAddress } = TEST_CUSTOMER;
    const secrets = [email, phone, ...Object.values(shippingAddress), TEST_OWNER_NOTIFICATION_EMAIL];
    for (const secret of [...secrets, shipped.token, cancelled.token, third.token]) {
      assert(secret);
      expect(log).not.toContain(secret);
    }
  });
});

describe('a payment event that failed is logged once as payment_event_failed, which alerts the owner', () => {
  const api = useTestApi();
  const { paidOrder } = adminActions(api);
  const failures = () => api.logger.fieldsOf('payment_event_failed');

  beforeEach(() => api.seed.catalog.products(RING));

  test('when handling it throws: 500, and the failed request is logged too', async () => {
    const { order, session } = await checkedOut(api);
    api.failNextCommits('fails');
    const event = api.payments.pay(session.id);

    expect((await deliver(api, event)).status).toBe(500);
    expect(failures()).toEqual([
      {
        reason: 'exception',
        orderId: order,
        paymentEventId: event.id,
        type: 'checkout_completed',
        error: expect.objectContaining({ message: 'The database is unavailable' }),
      },
    ]);
    expect(api.logger.fieldsOf('request_failed')).toHaveLength(1);
  });

  test('when an email cannot be sent: 503', async () => {
    const { order, session } = await checkedOut(api);
    api.mailer.failNextSend();

    expect((await deliver(api, api.payments.pay(session.id))).status).toBe(503);
    expect(failures()).toEqual([expect.objectContaining({ reason: 'email_failed', orderId: order })]);
  });

  test('when its signature is wrong: 400', async () => {
    const { session } = await checkedOut(api);
    const { body, headers } = api.payments.signed(api.payments.pay(session.id));
    const forged = { method: 'POST', body, headers: { ...headers, 'stripe-signature': 'not-a-signature' } };

    expect((await api.request('/api/payment-events', forged)).status).toBe(400);
    expect(failures()).toEqual([{ reason: 'invalid_signature' }]);
  });

  test('when a payment is for an expired order, or for none: 200', async () => {
    const { order, session } = await checkedOut(api);
    await deliver(api, api.payments.expire(session.id));
    const paid = api.payments.pay(session.id);
    assert(paid.type === 'checkout_completed');

    expect((await deliver(api, paid)).status).toBe(200);
    expect((await deliver(api, { ...paid, orderId: '20261101100000-ZZZZ' })).status).toBe(200);
    expect(failures().map(({ reason, orderId }) => ({ reason, orderId }))).toEqual([
      { reason: 'payment_not_applied', orderId: order },
      { reason: 'payment_not_applied', orderId: '20261101100000-ZZZZ' },
    ]);
  });

  test('but not a request without a signature, an event handled or delivered again, or one that fits no order', async () => {
    const { session } = await paidOrder();
    const again = api.payments.pay(session.id);
    await deliver(api, again);
    await deliver(api, again);
    await deliver(api, api.payments.expire(session.id));
    await api.request('/api/payment-events', { method: 'POST', body: '{}' });

    expect(failures()).toEqual([]);
    expect(api.logger.fieldsOf('payment_event_ignored')).toHaveLength(1);
  });
});

describe('a request that fails unexpectedly', () => {
  const api = useTestApi();

  beforeEach(() => api.seed.catalog.products(RING));

  test('is answered 500, uncached, and logged with its path and order number, without its query string', async () => {
    const { order, token } = await checkedOut(api);
    api.failNextCommits('fails');

    const res = await api.request(`/api/checkout/orders/${order}/cancel?token=${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(api.logger.fieldsOf('request_failed')).toEqual([
      {
        method: 'POST',
        path: `/api/checkout/orders/${order}/cancel`,
        orderId: order,
        error: expect.objectContaining({ name: 'Error', message: 'The database is unavailable' }),
      },
    ]);
    expect(JSON.stringify(api.logger.lines)).not.toContain(token);
  });

  test('a body that is not JSON is refused as before, and is no failure', async () => {
    const res = await api.request('/api/checkout/orders/20261101100000-ZZZZ/cancel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });

    expect(res.status).toBe(400);
    expect(api.logger.fieldsOf('request_failed')).toEqual([]);
  });
});

describe('an error in the log', () => {
  function logged(error: unknown) {
    const logger = createInMemoryLogger();
    logger.error('something_failed', { error });
    return logger.fieldsOf('something_failed')[0]?.error as Record<string, unknown>;
  }

  test('keeps what identifies it, and its cause, but no other property', () => {
    const cause = Object.assign(new Error('socket closed'), { code: 'ECONNRESET', socket: { remote: 'secret' } });
    const error = Object.assign(new Error('Stripe failed', { cause }), {
      type: 'StripeAPIError',
      statusCode: 500,
      requestId: 'req_1',
      raw: { email: 'hanako@example.com' },
    });

    expect(logged(error)).toEqual({
      name: 'Error',
      message: 'Stripe failed',
      stack: expect.stringContaining('Stripe failed'),
      type: 'StripeAPIError',
      statusCode: 500,
      requestId: 'req_1',
      cause: { name: 'Error', message: 'socket closed', stack: expect.any(String), code: 'ECONNRESET' },
    });
  });

  test('has no email address, in its message, its stack or its cause; package paths in the stack stay', () => {
    const error = new Error('Email address is not verified: <hanako.y+ring@mail.example.co.jp>', {
      cause: 'refused hanako@example.com',
    });
    error.stack = `Error: hanako@example.com\n    at file:///app/node_modules/@aws-sdk/client.js:1:2\n    at hono@4.13.12/index.js`;

    expect(logged(error)).toEqual({
      name: 'Error',
      message: 'Email address is not verified: <[email]>',
      stack: 'Error: [email]\n    at file:///app/node_modules/@aws-sdk/client.js:1:2\n    at hono@4.13.12/index.js',
      cause: { message: 'refused [email]' },
    });
  });

  test('an error that is its own cause is logged, not followed forever', () => {
    const error = new Error('loop');
    error.cause = error;

    expect(logged(error)).toMatchObject({ message: 'loop', cause: { message: 'loop' } });
  });

  test('each line is one object, as Lambda’s JSON format needs to make its fields searchable', () => {
    const written: unknown[][] = [];
    const write = (...args: unknown[]) => void written.push(args);
    consoleLogger({ info: write, warn: write, error: write }).info('order_placed', { orderId: '1' });

    expect(written).toEqual([[{ event: 'order_placed', orderId: '1' }]]);
  });
});
