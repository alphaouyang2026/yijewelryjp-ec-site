import { assert, beforeEach, describe, expect, test } from 'vitest';
import { checkedOut, deliver, stock, type Api } from './support/shopping';
import { TEST_OWNER_NOTIFICATION_EMAIL, useTestApi } from './support/test-api';

type Owner = Awaited<ReturnType<Api['owner']>>;

async function adminOrder(owner: Owner, orderNumber: string) {
  const res = await owner.client.api.admin.orders[':orderNumber'].$get({
    param: { orderNumber },
    query: { locale: 'ja' },
  });
  assert(res.status === 200);
  return res.json();
}

function cancel(owner: Owner, orderNumber: string, version: number) {
  return owner.client.api.admin.orders[':orderNumber'].cancellation.$post(
    { param: { orderNumber }, query: { locale: 'ja' }, json: { version } },
    { headers: owner.headers },
  );
}

function resolve(owner: Owner, orderNumber: string, version: number) {
  return owner.client.api.admin.orders[':orderNumber']['refund-failures'].resolution.$post(
    { param: { orderNumber }, query: { locale: 'ja' }, json: { version } },
    { headers: owner.headers },
  );
}

/** The refund failure notices the owner got (not, say, the new order notices). */
function refundFailureNotices(api: Api) {
  return api.mailer.outbox.filter(
    (email) => email.to === TEST_OWNER_NOTIFICATION_EMAIL && email.subject.startsWith('【返金失敗】'),
  );
}

describe('a refund that fails later', () => {
  const api = useTestApi();

  beforeEach(async () => {
    api.clock.set(new Date('2026-11-10T09:00:00+09:00'));
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', priceYen: 9_000, onHandStock: 10 }] },
    ]);
  });

  /** A customer checks out a ring and pays: its order number and checkout session. */
  async function paidOrder() {
    const checkout = await checkedOut(api);
    await deliver(api, api.payments.pay(checkout.session.id));
    return checkout;
  }

  /** A paid order the owner cancelled, refunded in full: its order number and checkout session. */
  async function cancelledOrder(owner: Owner) {
    const checkout = await paidOrder();
    const res = await cancel(owner, checkout.order, (await adminOrder(owner, checkout.order)).version);
    expect(res.status).toBe(200);
    return checkout;
  }

  test('a cancelled order records the failure and refunds less; it stays cancelled, its stock as it is', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    api.clock.set(new Date('2026-11-12T15:30:00+09:00'));

    const res = await deliver(api, api.payments.failRefund(session.id, { reason: 'expired_or_canceled_card' }));

    expect(res.status).toBe(200);
    // Days later: the owner signs in again.
    expect(await adminOrder(await api.owner(), order)).toMatchObject({
      status: 'cancelled',
      refundedYen: 0,
      refundFailures: [
        {
          refundId: session.refunds[0]?.id,
          amountYen: 9_800,
          reason: 'expired_or_canceled_card',
          recordedAt: '2026-11-12T06:30:00.000Z',
          resolvedAt: null,
        },
      ],
    });
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('the owner is told in Japanese: the order, the amount, why, how to reach the customer, and what to do', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);

    await deliver(api, api.payments.failRefund(session.id, { reason: 'expired_or_canceled_card' }));

    const notices = refundFailureNotices(api);
    expect(notices.map((email) => email.subject)).toEqual([`【返金失敗】ご注文番号 ${order}（¥9,800）`]);
    for (const part of [
      `ご注文番号：${order}`,
      '返金できなかった金額：¥9,800',
      '理由：元のカードが有効期限切れか、解約されています',
      '別の方法で返金してください',
      '「対応済みにする」',
      'hanako@example.com',
    ]) {
      expect(notices[0]?.text).toContain(part);
    }
  });

  test('a failure delivered again is recorded once, and the owner told once', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    const failed = api.payments.failRefund(session.id);

    for (const event of [failed, failed]) expect((await deliver(api, event)).status).toBe(200);

    expect((await adminOrder(owner, order)).refundFailures).toHaveLength(1);
    expect(refundFailureNotices(api)).toHaveLength(1);
  });

  test('a late report of the refund, from before it failed, does not bring the refunded amount back', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    const beforeFailing = api.payments.refund(session.id, 9_800);
    await deliver(api, api.payments.failRefund(session.id));

    expect((await deliver(api, beforeFailing)).status).toBe(200);

    expect(await adminOrder(owner, order)).toMatchObject({ refundedYen: 0, refundFailures: [{ amountYen: 9_800 }] });
  });

  test('a part refunded on the dashboard of a shipped order fails: recorded the same way; the order stays shipped', async () => {
    const owner = await api.owner();
    const { order, session } = await paidOrder();
    await owner.client.api.admin.orders[':orderNumber'].shipment.$post(
      {
        param: { orderNumber: order },
        query: { locale: 'ja' },
        json: { version: (await adminOrder(owner, order)).version, carrier: 'yamato', trackingNumber: '1' },
      },
      { headers: owner.headers },
    );
    await deliver(api, api.payments.refundOnDashboard(session.id, 3_000));
    await deliver(api, api.payments.refundOnDashboard(session.id, 2_000));

    await deliver(api, api.payments.failRefund(session.id, { refundId: session.refunds[0]?.id, reason: 'declined' }));

    expect(await adminOrder(owner, order)).toMatchObject({
      status: 'shipped',
      refundedYen: 2_000,
      refundFailures: [{ amountYen: 3_000, reason: 'declined', resolvedAt: null }],
    });
  });

  test('once a refund failed, a later refund is recorded as the payment service has it', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    await deliver(api, api.payments.failRefund(session.id));

    // The owner refunds the customer again on the dashboard.
    await deliver(api, api.payments.refundOnDashboard(session.id, 9_800));

    expect(await adminOrder(owner, order)).toMatchObject({ refundedYen: 9_800, refundFailures: [{ resolvedAt: null }] });
  });

  test('a notice the mail service cannot send: the failure stays recorded and the service is asked to deliver again; then the notice goes once', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    const failed = api.payments.failRefund(session.id);
    api.mailer.failNextSend({ to: TEST_OWNER_NOTIFICATION_EMAIL });

    const first = await deliver(api, failed);
    const again = await deliver(api, failed);

    expect(first.status).toBe(503);
    expect(again.status).toBe(200);
    expect((await adminOrder(owner, order)).refundFailures).toHaveLength(1);
    expect(refundFailureNotices(api)).toHaveLength(1);
  });

  test('the payment service cannot tell the refunds: nothing is recorded, and the event is delivered again', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    const failed = api.payments.failRefund(session.id);
    api.payments.failNextRefundState();

    const first = await deliver(api, failed);
    const recordedMeanwhile = (await adminOrder(owner, order)).refundFailures;
    const again = await deliver(api, failed);

    expect(first.status).toBe(500);
    expect(recordedMeanwhile).toEqual([]);
    expect(again.status).toBe(200);
    expect((await adminOrder(owner, order)).refundFailures).toHaveLength(1);
  });

  test('a failure for no order of the store is ignored', async () => {
    const res = await deliver(api, { type: 'refund_failed', id: 'evt_elsewhere', orderId: '20261101100000-ZZZZ' });

    expect(res.status).toBe(200);
  });

  test('the admin’s list marks an order with a failure the owner has not resolved', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    await deliver(api, api.payments.failRefund(session.id));

    const res = await owner.client.api.admin.orders.$get({ query: {} });

    assert(res.status === 200);
    const listed = (await res.json()).orders.find((summary) => summary.orderNumber === order);
    expect(listed).toMatchObject({ status: 'cancelled', refundFailed: true });
  });

  test('the owner marks the failures resolved once they refunded the customer another way: the amounts and status stay', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    await deliver(api, api.payments.failRefund(session.id));
    api.clock.set(new Date('2026-11-13T10:00:00+09:00'));
    // A day later: the owner signs in again.
    const later = await api.owner();

    const res = await resolve(later, order, (await adminOrder(later, order)).version);

    expect(res.status).toBe(200);
    const resolved = {
      status: 'cancelled',
      refundedYen: 0,
      refundFailures: [{ amountYen: 9_800, resolvedAt: '2026-11-13T01:00:00.000Z' }],
    };
    expect(await res.json()).toMatchObject(resolved);
    expect(await adminOrder(later, order)).toMatchObject(resolved);
    const list = await later.client.api.admin.orders.$get({ query: {} });
    assert(list.status === 200);
    expect((await list.json()).orders.find((summary) => summary.orderNumber === order)).toMatchObject({
      refundFailed: false,
    });
  });

  test('resolving from an outdated version (say, another refund failed since) is refused: 409 stale_version', async () => {
    const owner = await api.owner();
    const { order, session } = await cancelledOrder(owner);
    await deliver(api, api.payments.failRefund(session.id));
    const before = await adminOrder(owner, order);

    const res = await resolve(owner, order, before.version - 1);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'stale_version' });
    expect(await adminOrder(owner, order)).toEqual(before);
  });

  test('with nothing to resolve, the order stays as it is; no order has the number: 404', async () => {
    const owner = await api.owner();
    const { order } = await paidOrder();
    const before = await adminOrder(owner, order);

    const nothing = await resolve(owner, order, before.version);
    const missing = await resolve(owner, '20261101100000-ZZZZ', 1);

    expect(nothing.status).toBe(200);
    expect(await adminOrder(owner, order)).toEqual(before);
    expect(missing.status).toBe(404);
  });

  test('cancelling resolves the failures left, and keeps when the owner resolved the ones before', async () => {
    const owner = await api.owner();
    const { order, session } = await paidOrder();
    await deliver(api, api.payments.refundOnDashboard(session.id, 3_000));
    await deliver(api, api.payments.failRefund(session.id, { refundId: session.refunds[0]?.id }));
    api.clock.set(new Date('2026-11-10T10:00:00+09:00'));
    await resolve(owner, order, (await adminOrder(owner, order)).version);
    await deliver(api, api.payments.refundOnDashboard(session.id, 2_000));
    await deliver(api, api.payments.failRefund(session.id, { refundId: session.refunds[1]?.id }));
    api.clock.set(new Date('2026-11-10T11:00:00+09:00'));

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(200);
    expect(await adminOrder(owner, order)).toMatchObject({
      status: 'cancelled',
      refundFailures: [
        { amountYen: 3_000, resolvedAt: '2026-11-10T01:00:00.000Z' },
        { amountYen: 2_000, resolvedAt: '2026-11-10T02:00:00.000Z' },
      ],
    });
  });
});

describe('a refund that fails while the order is being cancelled', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', priceYen: 9_000, onHandStock: 10 }] },
    ]);
  });

  /** A paid order the owner set out to cancel, whose refund was pending and then failed. */
  async function failedWhileCancelling() {
    const { order, session } = await checkedOut(api);
    await deliver(api, api.payments.pay(session.id));
    const owner = await api.owner();
    api.payments.nextRefunds('pends');
    await cancel(owner, order, (await adminOrder(owner, order)).version);
    await deliver(api, api.payments.failRefund(session.id, { reason: 'insufficient_funds' }));
    return { order, session, owner };
  }

  test('a pending refund fails: the cancellation stays in progress; continuing refunds again, then cancels', async () => {
    const { order, session, owner } = await failedWhileCancelling();

    const failed = await adminOrder(owner, order);
    const continued = await cancel(owner, order, failed.version);

    expect(failed).toMatchObject({ status: 'paid', cancelling: true, refundFailures: [{ reason: 'insufficient_funds' }] });
    expect(continued.status).toBe(200);
    expect(await continued.json()).toMatchObject({ status: 'cancelled', refundedYen: 9_800 });
    expect(session.refunds.map((refund) => refund.status)).toEqual(['failed', 'succeeded']);
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 10, reserved: 0 } });
  });

  test('the owner is told to deal with the cause and continue cancelling, not to refund the customer another way', async () => {
    const { order } = await failedWhileCancelling();

    const notices = refundFailureNotices(api);

    expect(notices.map((email) => email.subject)).toEqual([`【返金失敗】ご注文番号 ${order}（¥9,800）`]);
    expect(notices[0]?.text).toContain('「キャンセルを続ける」');
    expect(notices[0]?.text).toContain('別の方法では返金しないでください');
    expect(notices[0]?.text).not.toContain('別の方法で返金してください');
    expect(notices[0]?.text).not.toContain('「対応済みにする」');
  });

  test('continuing refunds the customer again: the cancellation resolves the failure, and the list no longer marks it', async () => {
    const { order, owner } = await failedWhileCancelling();
    api.clock.set(new Date('2026-01-01T00:20:00+09:00'));

    const continued = await cancel(owner, order, (await adminOrder(owner, order)).version);

    const cancelled = {
      status: 'cancelled',
      refundedYen: 9_800,
      refundFailures: [{ reason: 'insufficient_funds', resolvedAt: '2025-12-31T15:20:00.000Z' }],
    };
    expect(await continued.json()).toMatchObject(cancelled);
    expect(await adminOrder(owner, order)).toMatchObject(cancelled);
    const list = await owner.client.api.admin.orders.$get({ query: {} });
    assert(list.status === 200);
    expect((await list.json()).orders.find((summary) => summary.orderNumber === order)).toMatchObject({
      refundFailed: false,
    });
  });

  test('the failures of an order being cancelled are not marked resolved by hand: 409 invalid_status_transition', async () => {
    const { order, owner } = await failedWhileCancelling();
    const before = await adminOrder(owner, order);

    const res = await resolve(owner, order, before.version);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'invalid_status_transition' });
    expect(await adminOrder(owner, order)).toEqual(before);
  });

  test('the refund fails just as the order is cancelled: it is not cancelled (202), and the failure shows', async () => {
    const { order, session } = await checkedOut(api);
    await deliver(api, api.payments.pay(session.id));
    const owner = await api.owner();
    api.failNextCommits(() => deliver(api, api.payments.failRefund(session.id)));

    const res = await cancel(owner, order, (await adminOrder(owner, order)).version);

    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({
      status: 'paid',
      cancelling: true,
      refundedYen: 0,
      refundFailures: [{ amountYen: 9_800 }],
    });
    expect(await stock(api, 'moon-ring')).toEqual({ 'moon-ring-9': { onHand: 9, reserved: 0 } });
  });
});
