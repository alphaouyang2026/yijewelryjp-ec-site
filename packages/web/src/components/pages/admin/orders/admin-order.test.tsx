import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test } from 'vitest';
import type { AdminOrder } from '../../../../api';
import { mockApi, ownerSession } from '../../../../test/api-mocks';
import { renderRoute } from '../../../../test/render';
import { server } from '../../../../test/server';

const paidOrder: AdminOrder = {
  orderNumber: '20261101100000-7KQ3',
  status: 'paid',
  placedAt: '2026-11-01T01:00:00.000Z',
  orderedIn: 'zh',
  lines: [{ name: '月のリング', variantLabel: '9号', unitPriceYen: 9_000, quantity: 2, lineAmountYen: 18_000 }],
  subtotalYen: 18_000,
  shippingYen: 800,
  totalYen: 18_800,
  taxIncludedYen: 1_709,
  shippingAddress: {
    name: '山田 花子',
    postalCode: '150-0001',
    prefecture: '東京都',
    city: '渋谷区',
    line1: '神宮前1-2-3',
    line2: 'ジュエリービル 401',
  },
  email: 'hanako@example.com',
  phone: '+819012345678',
  shipment: null,
  shippingNoticeSent: false,
  cancelling: false,
  cancellationNoticeSent: false,
  unreturnedLines: [],
  refundedYen: 0,
  refundFailures: [],
  version: 5,
};

const shippedOrder: AdminOrder = {
  ...paidOrder,
  status: 'shipped',
  shipment: { carrier: 'other', carrierName: '西濃運輸', trackingNumber: 'A-1', shippedAt: '2026-11-03T06:00:00.000Z' },
  shippingNoticeSent: true,
  version: 7,
};

const cancelledOrder: AdminOrder = {
  ...paidOrder,
  status: 'cancelled',
  cancellationNoticeSent: true,
  refundedYen: 18_800,
  version: 8,
};

/** Each term of the page's first description list with its value. */
function details() {
  const list = screen.getAllByRole('term')[0]?.closest('dl');
  if (!list) throw new Error('No description list');
  return within(list)
    .getAllByRole('term')
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
}

test('an order’s page shows its status, the customer’s contact details, its lines and amounts, and where it ships', async () => {
  const requests: URL[] = [];
  server.use(mockApi.adminSession(ownerSession), mockApi.adminOrder(paidOrder, requests));

  renderRoute('/admin/orders/20261101100000-7KQ3');

  expect(await screen.findByRole('heading', { level: 1, name: '注文 20261101100000-7KQ3' })).toBeInTheDocument();
  expect(details()).toEqual([
    ['注文日時', '2026年11月1日 10:00'],
    ['状態', '支払い済み'],
    ['注文時の言語', '中文'],
    ['メールアドレス', 'hanako@example.com'],
    ['電話番号', '+819012345678'],
  ]);
  expect(within(screen.getByRole('table')).getByText('月のリング')).toBeInTheDocument();
  expect(screen.getByText('合計').nextElementSibling).toHaveTextContent('¥18,800（うち消費税 ¥1,709）');
  expect(screen.getByText('渋谷区神宮前1-2-3', { exact: false })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '注文一覧へ' })).toHaveAttribute('href', '/admin/orders');
  expect(requests.map((url) => Object.fromEntries(url.searchParams))).toEqual([{ locale: 'ja' }]);
});

test('before the payment, the page says the contact details and address come with it', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder({ ...paidOrder, status: 'pending_payment', shippingAddress: null, email: null, phone: null }),
  );

  renderRoute('/zh/admin/orders/20261101100000-7KQ3');

  expect(await screen.findByRole('heading', { level: 1, name: '订单 20261101100000-7KQ3' })).toBeInTheDocument();
  expect(details()).toEqual([
    ['下单时间', '2026年11月1日 10:00'],
    ['状态', '待付款'],
    ['下单时的语言', '中文'],
    ['邮箱', '—'],
    ['电话', '—'],
  ]);
  expect(screen.getByText('确认付款后显示。')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '标记为已发货' })).not.toBeInTheDocument();
});

test('the owner ships a paid order: the carrier (named, for another one) and tracking number go with the CSRF token', async () => {
  let current = paidOrder;
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(() => current),
    mockApi.adminShipOrder(() => {
      current = shippedOrder;
      return { status: 200, body: shippedOrder };
    }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.selectOptions(await screen.findByLabelText('配送業者'), 'その他');
  await user.type(screen.getByLabelText('配送業者名'), '西濃運輸');
  await user.type(screen.getByLabelText('伝票番号'), 'A-1');
  await user.click(screen.getByRole('button', { name: '発送済みにする' }));

  expect(await screen.findByText('発送済みにしました。')).toBeInTheDocument();
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(new URL(requests[0]?.url ?? '').searchParams.get('locale')).toBe('ja');
  expect(await requests[0]?.json()).toEqual({ version: 5, carrier: 'other', carrierName: '西濃運輸', trackingNumber: 'A-1' });
  await waitFor(() =>
    expect(details()).toEqual([
      ['注文日時', '2026年11月1日 10:00'],
      ['状態', '発送済み'],
      ['注文時の言語', '中文'],
      ['メールアドレス', 'hanako@example.com'],
      ['電話番号', '+819012345678'],
      ['配送業者', '西濃運輸'],
      ['伝票番号', 'A-1'],
      ['発送日時', '2026年11月3日 15:00'],
    ]),
  );
  expect(screen.queryByRole('button', { name: '発送済みにする' })).not.toBeInTheDocument();
});

test('a carrier of the list goes without a name', async () => {
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(paidOrder),
    mockApi.adminShipOrder({ status: 200, body: { ...shippedOrder, shipment: null } }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.selectOptions(await screen.findByLabelText('配送業者'), '佐川急便');
  await user.type(screen.getByLabelText('伝票番号'), '1234');
  await user.click(screen.getByRole('button', { name: '発送済みにする' }));

  await screen.findByText('発送済みにしました。');
  expect(screen.queryByLabelText('配送業者名')).not.toBeInTheDocument();
  expect(await requests[0]?.json()).toEqual({ version: 5, carrier: 'sagawa', trackingNumber: '1234' });
});

test('the shipment form shows the API’s errors next to each field', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(paidOrder),
    mockApi.adminShipOrder({
      status: 400,
      body: {
        error: 'invalid_input',
        fields: [
          { path: 'carrierName', code: 'required' },
          { path: 'trackingNumber', code: 'too_long' },
        ],
      },
    }),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.selectOptions(await screen.findByLabelText('配送業者'), 'その他');
  await user.type(screen.getByLabelText('伝票番号'), 'x'.repeat(41));
  await user.click(screen.getByRole('button', { name: '発送済みにする' }));

  await waitFor(() => expect(screen.getByLabelText('配送業者名')).toHaveAccessibleDescription('入力してください。'));
  expect(screen.getByLabelText('伝票番号')).toHaveAccessibleDescription('長すぎます。');
  expect(screen.getByLabelText('配送業者')).not.toHaveAttribute('aria-invalid');
});

test('a shipping notice that could not be sent says so, and the owner sends it again', async () => {
  let current: AdminOrder = { ...shippedOrder, shippingNoticeSent: false };
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(() => current),
    mockApi.adminSendShippingNotice(() => {
      current = shippedOrder;
      return { status: 200, body: shippedOrder };
    }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  expect(await screen.findByText('発送通知メールをお客様に送信できませんでした。')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '発送通知メールを送信' }));

  expect(await screen.findByText('発送通知メールを送信しました。')).toBeInTheDocument();
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(new URL(requests[0]?.url ?? '').searchParams.get('locale')).toBe('ja');
  await waitFor(() => expect(screen.queryByText('発送通知メールをお客様に送信できませんでした。')).not.toBeInTheDocument());
});

test('a shipping notice that still cannot be sent is not said to be sent', async () => {
  const unsent: AdminOrder = { ...shippedOrder, shippingNoticeSent: false };
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(unsent),
    mockApi.adminSendShippingNotice({ status: 200, body: unsent }),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.click(await screen.findByRole('button', { name: '発送通知メールを送信' }));

  expect(await screen.findByText('保存できませんでした。時間をおいて、もう一度お試しください。')).toBeInTheDocument();
  expect(screen.queryByText('発送通知メールを送信しました。')).not.toBeInTheDocument();
  expect(screen.getByText('発送通知メールをお客様に送信できませんでした。')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '発送通知メールを送信' })).toBeEnabled();
});

test('an order refunded in part shows how much', async () => {
  server.use(mockApi.adminSession(ownerSession), mockApi.adminOrder({ ...shippedOrder, refundedYen: 3_000 }));

  renderRoute('/admin/orders/20261101100000-7KQ3');

  await screen.findByRole('heading', { level: 1 });
  expect(details().at(-1)).toEqual(['返金額', '¥3,000']);
});

test('the owner cancels a paid order once they confirm: the version goes with the CSRF token, and the page shows it cancelled', async () => {
  let current = paidOrder;
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(() => current),
    mockApi.adminCancelOrder(() => {
      current = cancelledOrder;
      return { status: 200, body: cancelledOrder };
    }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  const panel = await screen.findByRole('region', { name: 'キャンセルと返金' });
  expect(within(panel).getByText('この注文をキャンセルし、お支払い金額 ¥18,800 を Stripe で全額返金します。売れた数量は在庫に戻ります。')).toBeInTheDocument();
  await user.click(within(panel).getByRole('button', { name: 'キャンセルして返金…' }));
  expect(requests).toEqual([]);
  expect(within(panel).getByText('キャンセルは取り消せません。この注文をキャンセルしますか？')).toBeInTheDocument();
  await user.click(within(panel).getByRole('button', { name: 'キャンセルして返金する' }));

  expect(await screen.findByText('キャンセルし、全額返金しました。')).toBeInTheDocument();
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(new URL(requests[0]?.url ?? '').searchParams.get('locale')).toBe('ja');
  expect(await requests[0]?.json()).toEqual({ version: 5 });
  await waitFor(() => expect(details()[1]).toEqual(['状態', 'キャンセル']));
  expect(details().at(-1)).toEqual(['返金額', '¥18,800']);
  expect(screen.queryByRole('region', { name: 'キャンセルと返金' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '発送済みにする' })).not.toBeInTheDocument();
});

test('the owner can step back from cancelling: nothing is sent', async () => {
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(paidOrder),
    mockApi.adminCancelOrder({ status: 200, body: cancelledOrder }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.click(await screen.findByRole('button', { name: 'キャンセルして返金…' }));
  await user.click(screen.getByRole('button', { name: 'やめる' }));

  expect(screen.getByRole('button', { name: 'キャンセルして返金…' })).toBeInTheDocument();
  expect(requests).toEqual([]);
});

test('a refund not confirmed yet: the page says the cancellation is in progress, offers to continue it, and does not offer to ship', async () => {
  const cancelling: AdminOrder = { ...paidOrder, cancelling: true, version: 6 };
  let current = paidOrder;
  const requests: Request[] = [];
  const answers = [
    () => {
      current = cancelling;
      return { status: 202 as const, body: cancelling };
    },
    () => {
      current = cancelledOrder;
      return { status: 200 as const, body: cancelledOrder };
    },
  ];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(() => current),
    mockApi.adminCancelOrder(() => (answers.shift() ?? answers[0])!(), requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.click(await screen.findByRole('button', { name: 'キャンセルして返金…' }));
  await user.click(screen.getByRole('button', { name: 'キャンセルして返金する' }));

  expect(await screen.findByText('返金を処理中です。しばらくしてから「キャンセルを続ける」を押してください。')).toBeInTheDocument();
  expect(
    await screen.findByText('返金の完了を確認できていないため、キャンセルは処理中です。この間は発送できません。'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '発送済みにする' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'キャンセルして返金…' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'キャンセルを続ける' }));

  expect(await screen.findByText('キャンセルし、全額返金しました。')).toBeInTheDocument();
  expect(await requests[1]?.json()).toEqual({ version: 6 });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'キャンセルを続ける' })).not.toBeInTheDocument());
});

test('the payment service refuses the refund: the page says so, and the order stays paid', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(paidOrder),
    mockApi.adminCancelOrder({ status: 502, body: { error: 'refund_refused' } }),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  await user.click(await screen.findByRole('button', { name: 'キャンセルして返金…' }));
  await user.click(screen.getByRole('button', { name: 'キャンセルして返金する' }));

  expect(
    await screen.findByText('Stripe が返金を受け付けなかったため、キャンセルできませんでした。注文は支払い済みのままです。'),
  ).toBeInTheDocument();
  expect(details()[1]).toEqual(['状態', '支払い済み']);
  expect(screen.getByRole('button', { name: '発送済みにする' })).toBeInTheDocument();
});

test('a cancellation notice that could not be sent says so, and the owner sends it again', async () => {
  let current: AdminOrder = { ...cancelledOrder, cancellationNoticeSent: false };
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(() => current),
    mockApi.adminSendCancellationNotice(() => {
      current = cancelledOrder;
      return { status: 200, body: cancelledOrder };
    }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  expect(await screen.findByText('キャンセル通知メールをお客様に送信できませんでした。')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'キャンセル通知メールを送信' }));

  expect(await screen.findByText('キャンセル通知メールを送信しました。')).toBeInTheDocument();
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  await waitFor(() => expect(screen.queryByText('キャンセル通知メールをお客様に送信できませんでした。')).not.toBeInTheDocument());
});

test('a cancelled order lists what did not go back to stock, as its variant was removed', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder({
      ...cancelledOrder,
      unreturnedLines: [{ name: '月のリング', variantLabel: '9号', sku: 'moon-ring-9', quantity: 2 }],
    }),
  );

  renderRoute('/admin/orders/20261101100000-7KQ3');

  expect(
    await screen.findByText(
      '次の商品は、規格が削除されているため在庫に戻していません。必要なら、商品の編集で在庫数を直してください。',
    ),
  ).toBeInTheDocument();
  expect(screen.getByText('月のリング（9号）× 2')).toBeInTheDocument();
});

test('failed refunds show the amount, why and when, what to do; the owner marks them resolved', async () => {
  const failed: AdminOrder = {
    ...cancelledOrder,
    refundedYen: 0,
    refundFailures: [
      {
        refundId: 're_1',
        amountYen: 18_800,
        reason: 'expired_or_canceled_card',
        recordedAt: '2026-11-12T06:30:00.000Z',
        resolvedAt: null,
      },
    ],
    version: 9,
  };
  const resolved: AdminOrder = {
    ...failed,
    refundFailures: [{ ...failed.refundFailures[0]!, resolvedAt: '2026-11-13T01:00:00.000Z' }],
    version: 10,
  };
  let current = failed;
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder(() => current),
    mockApi.adminResolveRefundFailures(() => {
      current = resolved;
      return { status: 200, body: resolved };
    }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/orders/20261101100000-7KQ3');

  const section = await screen.findByRole('region', { name: '返金の失敗' });
  expect(within(section).getByText('¥18,800：元のカードが有効期限切れか、解約されています')).toBeInTheDocument();
  expect(within(section).getByText('2026年11月12日 15:30 に記録')).toBeInTheDocument();
  expect(within(section).getByText(/別の方法で返金してから/)).toBeInTheDocument();
  await user.click(within(section).getByRole('button', { name: '対応済みにする' }));

  expect(await screen.findByText('返金の失敗を対応済みにしました。')).toBeInTheDocument();
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(await requests[0]?.json()).toEqual({ version: 9 });
  await waitFor(() => expect(within(section).getByText('2026年11月13日 10:00 に対応済み')).toBeInTheDocument());
  expect(within(section).queryByRole('button', { name: '対応済みにする' })).not.toBeInTheDocument();
});

test('a refund that failed while the order is being cancelled: the owner is told to continue cancelling, not to mark it resolved', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder({
      ...paidOrder,
      cancelling: true,
      refundFailures: [
        {
          refundId: 're_1',
          amountYen: 18_800,
          reason: 'insufficient_funds',
          recordedAt: '2026-11-12T06:30:00.000Z',
          resolvedAt: null,
        },
      ],
    }),
  );

  renderRoute('/admin/orders/20261101100000-7KQ3');

  const section = await screen.findByRole('region', { name: '返金の失敗' });
  expect(within(section).getByText(/「キャンセルを続ける」を押すと、改めて返金/)).toBeInTheDocument();
  expect(within(section).getByText(/別の方法では返金しないでください/)).toBeInTheDocument();
  expect(within(section).queryByText(/別の方法で返金してから/)).not.toBeInTheDocument();
  expect(within(section).queryByRole('button', { name: '対応済みにする' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'キャンセルを続ける' })).toBeInTheDocument();
});

test('failed refunds read in the page’s locale', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminOrder({
      ...cancelledOrder,
      refundFailures: [
        { refundId: 're_1', amountYen: 3_000, reason: 'declined', recordedAt: '2026-11-12T06:30:00.000Z', resolvedAt: null },
      ],
    }),
  );

  renderRoute('/en/admin/orders/20261101100000-7KQ3');

  const section = await screen.findByRole('region', { name: 'Failed refunds' });
  expect(within(section).getByText('¥3,000: Stripe’s partner bank declined the refund')).toBeInTheDocument();
  expect(within(section).getByRole('button', { name: 'Mark resolved' })).toBeInTheDocument();
});
