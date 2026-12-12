import { assert, beforeEach, describe, expect, test } from 'vitest';
import { checkedOut, deliver, orderLookup, stock, type Api, type Locale } from './support/shopping';
import { useTestApi } from './support/test-api';

type Owner = Awaited<ReturnType<Api['owner']>>;

/** What the owner does to orders in the admin, on `api`. */
function adminActions(api: Api) {
  return {
    /** A customer checks out (one ring, unless `lines`) and pays: its order number, token and checkout session. */
    async paidOrder(options?: Parameters<typeof checkedOut>[1]) {
      const checkout = await checkedOut(api, options);
      await deliver(api, api.payments.pay(checkout.session.id));
      return checkout;
    },

    /** The order as the admin shows it. */
    async adminOrder(owner: Owner, orderNumber: string) {
      const res = await owner.client.api.admin.orders[':orderNumber'].$get({
        param: { orderNumber },
        query: { locale: 'ja' },
      });
      assert(res.status === 200);
      return res.json();
    },

    /** The owner cancels the order (or continues cancelling it) from `version`, the answer in `locale`. */
    cancel(owner: Owner, orderNumber: string, version: number, locale: Locale = 'ja') {
      return owner.client.api.admin.orders[':orderNumber'].cancellation.$post(
        { param: { orderNumber }, query: { locale }, json: { version } },
        { headers: owner.headers },
      );
    },

    /** The owner ships the order from `version`. */
    ship(owner: Owner, orderNumber: string, version: number) {
      return owner.client.api.admin.orders[':orderNumber'].shipment.$post(
        { param: { orderNumber }, query: { locale: 'ja' }, json: { version, carrier: 'yamato', trackingNumber: '1' } },
        { headers: owner.headers },
      );
    },
  };
}

describe('cancelling an order', () => {
  const api = useTestApi();
  const { paidOrder, adminOrder, cancel, ship } = adminActions(api);

  beforeEach(async () => {
    await api.seed.catalog.products([
      {
        slug: 'moon-ring',
        name: { ja: '月のリング', zh: '月亮戒指', en: 'Moon Ring' },
        variants: [{ sku: 'moon-ring-9', label: { ja: '9号' }, priceYen: 9_000, onHandStock: 10 }],
      },
    ]);
  });

  test('a paid order is refunded in full and cancelled: what it sold goes back to stock', async () => {
    const { order, token, session } = await paidOrder();
    const owner = await api.owner();
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 9, reserved: 0 } });

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(200);
    const cancelled = {
      status: 'cancelled',
      cancelling: false,
      refundedYen: 9_800,
      cancellationNoticeSent: true,
      unreturnedLines: [],
      refundFailures: [],
    };
    expect(await res.json()).toMatchObject(cancelled);
    expect(await adminOrder(owner, order)).toMatchObject(cancelled);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
    expect(session.refunds).toEqual([{ id: expect.any(String), amount: 9_800, status: 'succeeded', orderId: order }]);
    expect(await (await orderLookup(api.client(), order, token)).json()).toMatchObject({ status: 'cancelled' });
  });

  test.each([
    {
      locale: 'ja' as const,
      subject: (order: string) => `【Y&I Jewelry】ご注文をキャンセルしました（ご注文番号 ${order}）`,
      parts: ['山田 花子 様', 'お支払いいただいた ¥9,800 を全額返金いたしました。', '月のリング（9号）'],
      path: '/orders/',
    },
    {
      locale: 'zh' as const,
      subject: (order: string) => `【Y&I Jewelry】您的订单已取消（订单号 ${order}）`,
      parts: ['山田 花子 您好：', '您支付的 ¥9,800 已全额退款。', '月亮戒指（9号）'],
      path: '/zh/orders/',
    },
    {
      locale: 'en' as const,
      subject: (order: string) => `[Y&I Jewelry] Your order has been cancelled (order ${order})`,
      parts: ['Dear 山田 花子,', 'the ¥9,800 you paid has been refunded in full.', 'Moon Ring (9号)'],
      path: '/en/orders/',
    },
  ])('the customer is told, in the locale they ordered in ($locale): cancelled, refunded, the order and its page', async (expected) => {
    const { order, token } = await paidOrder({ locale: expected.locale });
    const owner = await api.owner();
    const sentBefore = api.mailer.outbox.length;

    await cancel(owner, order, (await adminOrder(owner, order)).version);

    const emails = api.mailer.outbox.slice(sentBefore);
    expect(emails.map((email) => [email.to, email.subject])).toEqual([['hanako@example.com', expected.subject(order)]]);
    for (const part of [...expected.parts, `https://shop.test${expected.path}${order}?token=${token}`]) {
      expect(emails[0]?.text).toContain(part);
    }
  });

  test('a part refunded on the payment service’s dashboard before: only the rest is refunded', async () => {
    const { order, session } = await paidOrder();
    await deliver(api, api.payments.refundOnDashboard(session.id, 3_000));
    const owner = await api.owner();

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(await res.json()).toMatchObject({ status: 'cancelled', refundedYen: 9_800 });
    expect(session.refunds.map((refund) => [refund.amount, refund.status])).toEqual([
      [3_000, 'succeeded'],
      [6_800, 'succeeded'],
    ]);
  });

  test('a variant removed since the order: the order is refunded and cancelled all the same; the admin lists what did not go back to stock', async () => {
    await api.seed.catalog.products([
      {
        slug: 'moon-ring',
        name: { ja: '月のリング' },
        variants: [
          { sku: 'moon-ring-9', label: { ja: '9号' }, priceYen: 9_000, onHandStock: 10 },
          { sku: 'moon-ring-11', label: { ja: '11号' }, priceYen: 9_000, onHandStock: 10 },
        ],
      },
    ]);
    const { order } = await paidOrder({
      lines: [
        ['moon-ring', 'moon-ring-9', 2],
        ['moon-ring', 'moon-ring-11', 1],
      ],
    });
    // The owner removed the 9号 variant meanwhile.
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-11', label: { ja: '11号' }, priceYen: 9_000, onHandStock: 5 }] },
    ]);
    const owner = await api.owner();

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: 'cancelled',
      refundedYen: 27_000,
      unreturnedLines: [{ name: '月のリング', variantLabel: '9号', sku: 'moon-ring-9', quantity: 2 }],
    });
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-11': { onHand: 6, reserved: 0 } });
  });

  test('only a paid order can be cancelled: any other is refused as it is, and nothing is refunded', async () => {
    const owner = await api.owner();
    const pending = await checkedOut(api);
    const expired = await checkedOut(api);
    await deliver(api, api.payments.expire(expired.session.id));
    const shipped = await paidOrder();
    expect((await ship(owner, shipped.order, (await adminOrder(owner, shipped.order)).version)).status).toBe(200);

    for (const { order, session } of [pending, expired, shipped]) {
      const before = await adminOrder(owner, order);

      const res = await cancel(owner, order, before.version);

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'invalid_status_transition' });
      expect(await adminOrder(owner, order)).toEqual(before);
      expect(session.refunds).toEqual([]);
    }
  });

  test('a cancelled order cannot be cancelled again', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    await cancel(owner, order, (await adminOrder(owner, order)).version);

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'invalid_status_transition' });
    expect(session.refunds).toHaveLength(1);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('an order changed since the owner opened it is not cancelled, nor refunded: 409 stale_version', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    const before = await adminOrder(owner, order);

    const res = await cancel(owner, order, before.version - 1);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'stale_version' });
    expect(await adminOrder(owner, order)).toEqual(before);
    expect(session.refunds).toEqual([]);
  });

  test('the owner asks twice at once (say, a double click): one cancels it, the other is stale; refunded once', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    const { version } = await adminOrder(owner, order);

    const answers = await Promise.all([cancel(owner, order, version), cancel(owner, order, version)]);

    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(session.refunds).toHaveLength(1);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('no order has the number: 404', async () => {
    const owner = await api.owner();

    const res = await cancel(owner, '20261101100000-ZZZZ', 1);

    expect(res.status).toBe(404);
  });

  test('without a version, or with one that is not a number, is refused: 400', async () => {
    const { order } = await paidOrder();
    const owner = await api.owner();

    const res = await cancel(owner, order, 'x' as never);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'version', code: 'invalid' }] });
  });
});

describe('a cancellation whose refund is not confirmed at once', () => {
  const api = useTestApi();
  const { paidOrder, adminOrder, cancel, ship } = adminActions(api);

  beforeEach(async () => {
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', priceYen: 9_000, onHandStock: 10 }] },
    ]);
  });

  test('a refund still pending: the cancellation stays in progress (202), and the order cannot ship meanwhile', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.payments.nextRefunds('pends');

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ status: 'paid', cancelling: true, cancellationNoticeSent: false });
    const shipping = await ship(owner, order, (await adminOrder(owner, order)).version);
    expect(shipping.status).toBe(409);
    expect(await shipping.json()).toEqual({ error: 'invalid_status_transition' });
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 9, reserved: 0 } });
    expect(session.refunds.map((refund) => refund.status)).toEqual(['pending']);
  });

  test('continuing while the refund is pending changes nothing; once it succeeded, continuing cancels the order, refunded once', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.payments.nextRefunds('pends');
    await cancel(owner, order, (await adminOrder(owner, order)).version);

    const stillPending = await cancel(owner, order, (await adminOrder(owner, order)).version);
    await deliver(api, api.payments.settleRefunds(session.id));
    const settled = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(stillPending.status).toBe(202);
    expect(settled.status).toBe(200);
    expect(await settled.json()).toMatchObject({ status: 'cancelled', cancelling: false, refundedYen: 9_800 });
    expect(session.refunds).toHaveLength(1);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('the payment service’s answer was lost after it refunded: continuing finds the refund, and does not refund again', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.payments.nextRefunds('times_out');

    const lost = await cancel(owner, order, (await adminOrder(owner, order)).version);
    const continued = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(lost.status).toBe(202);
    expect(continued.status).toBe(200);
    expect(await continued.json()).toMatchObject({ status: 'cancelled' });
    expect(session.refunds).toHaveLength(1);
  });

  test('the payment service is down: nothing is refunded yet; continuing refunds and cancels', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.payments.nextRefunds('is_down');

    const down = await cancel(owner, order, (await adminOrder(owner, order)).version);
    const refundedNone = session.refunds.length;
    const continued = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(down.status).toBe(202);
    expect(refundedNone).toBe(0);
    expect(continued.status).toBe(200);
    expect(session.refunds).toHaveLength(1);
  });

  test('the payment service refuses the refund: 502 refund_refused; the order stays paid, and can ship', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.payments.nextRefunds('refuses');

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'refund_refused' });
    expect(await adminOrder(owner, order)).toMatchObject({ status: 'paid', cancelling: false, refundedYen: 0 });
    expect(session.refunds).toEqual([]);
    expect((await ship(owner, order, (await adminOrder(owner, order)).version)).status).toBe(200);
  });
});

describe('a cancellation whose database write fails', () => {
  const api = useTestApi();
  const { paidOrder, adminOrder, cancel } = adminActions(api);

  beforeEach(async () => {
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', priceYen: 9_000, onHandStock: 10 }] },
    ]);
  });

  test('a write that fails is made again: the order is cancelled once, its stock returned once', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.failNextCommits('fails');

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'cancelled', cancellationNoticeSent: true });
    expect(session.refunds).toHaveLength(1);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('writes that keep failing leave the cancellation in progress (202), refunded; continuing cancels it, without refunding again', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.failNextCommits('fails', 'fails', 'fails');

    const failing = await cancel(owner, order, (await adminOrder(owner, order)).version);
    const stockMeanwhile = await stock(api, 'moon-ring');
    const continued = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(failing.status).toBe(202);
    expect(await failing.json()).toMatchObject({ status: 'paid', cancelling: true });
    expect(stockMeanwhile).toEqual({ 'moon-ring-9': { onHand: 9, reserved: 0 } });
    expect(continued.status).toBe(200);
    expect(session.refunds).toHaveLength(1);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('the database’s answer is lost after the write: the order reads cancelled, its stock returned once', async () => {
    const { order } = await paidOrder();
    const owner = await api.owner();
    api.failNextCommits('answer_lost');

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'cancelled', cancellationNoticeSent: true });
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('the payment service’s report of the refund changes the order at the same moment: it is read again, and cancelled', async () => {
    const { order, session } = await paidOrder();
    const owner = await api.owner();
    api.failNextCommits(() => deliver(api, api.payments.refund(session.id, 9_800)));

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'cancelled', refundedYen: 9_800 });
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });
});

describe('the cancellation notice', () => {
  const api = useTestApi();
  const { paidOrder, adminOrder, cancel } = adminActions(api);

  beforeEach(async () => {
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', priceYen: 9_000, onHandStock: 10 }] },
    ]);
  });

  /** The owner sends the order's cancellation notice again. */
  function sendNoticeAgain(owner: Owner, orderNumber: string) {
    return owner.client.api.admin.orders[':orderNumber']['cancellation-notice'].$post(
      { param: { orderNumber }, query: { locale: 'ja' } },
      { headers: owner.headers },
    );
  }

  test('a notice the mail service cannot send leaves the order cancelled, and the admin says it is still to send; the owner sends it again, once', async () => {
    const { order } = await paidOrder();
    const owner = await api.owner();
    api.mailer.failNextSend({ to: 'hanako@example.com' });

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);
    const sentBefore = api.mailer.outbox.length;
    const first = await sendNoticeAgain(owner, order);
    const second = await sendNoticeAgain(owner, order);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'cancelled', cancellationNoticeSent: false });
    expect(await first.json()).toMatchObject({ cancellationNoticeSent: true });
    expect(await second.json()).toMatchObject({ cancellationNoticeSent: true });
    expect(api.mailer.outbox.slice(sentBefore).map((email) => email.to)).toEqual(['hanako@example.com']);
  });

  test('an order not cancelled has no notice to send: 409', async () => {
    const { order } = await paidOrder();
    const owner = await api.owner();

    const res = await sendNoticeAgain(owner, order);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'invalid_status_transition' });
  });
});
