import { HANAKO } from '../support/customer';
import { valueOf } from '../support/details';
import { OWNER_EMAIL } from '../support/shop';
import { expect, test } from '../support/test';

test.beforeEach(({ shop }) =>
  shop.seed.products([{ slug: 'ring', name: { ja: '月のリング' }, variants: [{ label: { ja: '9号' }, priceYen: 9_800, onHandStock: 3 }] }]),
);

test('the owner ships an order: the customer gets the tracking number', async ({ shop, customer, owner }) => {
  const orderNumber = await customer.buy('ring');

  await owner.openOrder(orderNumber);
  await expect(valueOf(owner.page, '電話番号')).toHaveText(HANAKO.phone);
  await expect(owner.page.getByRole('region', { name: 'お届け先' })).toContainText('東京都渋谷区神宮前1-2-3');
  await owner.page.getByLabel('配送業者').selectOption('佐川急便');
  await owner.page.getByLabel('伝票番号').fill('1234-5678-9012');
  await owner.page.getByRole('button', { name: '発送済みにする' }).click();
  await owner.expectDone('発送済みにしました。');
  await expect(valueOf(owner.page, '状態')).toHaveText('発送済み');
  // A shipped order cannot be cancelled.
  await expect(owner.page.getByRole('button', { name: 'キャンセルして返金…' })).toBeHidden();

  const notice = shop.mail(HANAKO.email).at(-1);
  expect(notice?.subject).toBe(`【Y&I Jewelry】ご注文の商品を発送しました（ご注文番号 ${orderNumber}）`);
  expect(notice?.text).toContain('1234-5678-9012');
  await customer.openOrderFromEmail();
  await expect(valueOf(customer.page, 'ご注文状況')).toHaveText('発送済み');
  await expect(valueOf(customer.page, '伝票番号')).toHaveText('1234-5678-9012');
});

test('the owner cancels an order: it is refunded in full, and the piece is back in stock', async ({ shop, customer, owner }) => {
  const orderNumber = await customer.buy('ring');
  await expect(await owner.productRow('月のリング')).toContainText('2');

  await owner.openOrder(orderNumber);
  await owner.cancelOpenOrder();
  await owner.expectDone('キャンセルし、全額返金しました。');
  // Stripe reports the refund the store made, too.
  await shop.stripe.deliverEvents();

  expect(shop.stripe.refunded(orderNumber)).toBe(10_600);
  await owner.page.reload();
  await expect(valueOf(owner.page, '状態')).toHaveText('キャンセル');
  await expect(valueOf(owner.page, '返金額')).toHaveText('¥10,600');
  await expect((await owner.productRow('月のリング')).getByRole('cell', { name: '3', exact: true })).toBeVisible();

  expect(shop.mail(HANAKO.email).at(-1)?.text).toContain('¥10,600 を全額返金いたしました。');
  await customer.openOrderFromEmail();
  await expect(valueOf(customer.page, 'ご注文状況')).toHaveText('キャンセル済み');
});

test('a refund still processing: the order waits, and the owner continues once it is through', async ({ shop, customer, owner }) => {
  const orderNumber = await customer.buy('ring');
  shop.stripe.answerRefunds('pends');

  await owner.openOrder(orderNumber);
  await owner.cancelOpenOrder();
  await expect(owner.page.getByText('返金を処理中です。')).toBeVisible();
  // Not to be shipped meanwhile.
  await expect(owner.page.getByRole('button', { name: '発送済みにする' })).toBeHidden();

  shop.stripe.settleRefunds(orderNumber);
  await owner.page.getByRole('button', { name: 'キャンセルを続ける' }).click();
  await owner.expectDone('キャンセルし、全額返金しました。');
  // Continuing refunded nothing twice.
  expect(shop.stripe.refunded(orderNumber)).toBe(10_600);
});

test('Stripe refuses the refund: the order stays paid, and can still be shipped', async ({ shop, customer, owner }) => {
  const orderNumber = await customer.buy('ring');
  shop.stripe.answerRefunds('refuses');

  await owner.openOrder(orderNumber);
  await owner.cancelOpenOrder();
  await expect(owner.page.getByText('Stripe が返金を受け付けなかったため')).toBeVisible();
  await expect(valueOf(owner.page, '状態')).toHaveText('支払い済み');
  await expect(owner.page.getByRole('button', { name: '発送済みにする' })).toBeVisible();
  expect(shop.mail(HANAKO.email)).toHaveLength(1);
});

test('a refund made on Stripe fails later: the owner is told, and marks it dealt with', async ({ shop, customer, owner }) => {
  const orderNumber = await customer.buy('ring');
  await shop.stripe.refundOnDashboard(orderNumber, 3_000);
  await owner.openOrder(orderNumber);
  await expect(valueOf(owner.page, '返金額')).toHaveText('¥3,000');

  await shop.stripe.failLastRefund(orderNumber);
  expect(shop.mail(OWNER_EMAIL).at(-1)?.subject).toBe(`【返金失敗】ご注文番号 ${orderNumber}（¥3,000）`);
  await owner.page.goto('/admin/orders');
  await expect(owner.page.getByRole('row').filter({ hasText: orderNumber })).toContainText('返金失敗');

  await owner.openOrder(orderNumber);
  await expect(owner.page.getByText('¥3,000：元のカードが有効期限切れか、解約されています')).toBeVisible();
  await owner.page.getByRole('button', { name: '対応済みにする' }).click();
  await owner.expectDone('返金の失敗を対応済みにしました。');
});

test('the order list leaves out what was not paid', async ({ customer, otherCustomer, owner }) => {
  const paid = await customer.buy('ring');
  await otherCustomer.addToCart('ring');
  await otherCustomer.checkOut();
  const unpaid = await otherCustomer.orderBeingPaid();

  await owner.openSection('注文');
  await expect(owner.page.getByRole('link', { name: paid })).toBeVisible();
  await expect(owner.page.getByRole('link', { name: unpaid })).toBeHidden();
  await owner.page.getByRole('navigation', { name: '状態' }).getByRole('link', { name: '支払い待ち' }).click();
  await expect(owner.page.getByRole('link', { name: unpaid })).toBeVisible();
  await expect(owner.page.getByRole('link', { name: paid })).toBeHidden();
});

test.describe('the mail service fails', () => {
  test.use({ expectedErrors: ['order_email_failed'] });

  test('the order ships all the same, and the owner sends the notice again', async ({ shop, customer, owner }) => {
    await owner.openOrder(await customer.buy('ring'));
    shop.failNextMail(HANAKO.email);
    await owner.page.getByLabel('伝票番号').fill('1234');
    await owner.page.getByRole('button', { name: '発送済みにする' }).click();
    await expect(owner.page.getByText('発送通知メールをお客様に送信できませんでした。')).toBeVisible();
    expect(shop.mail(HANAKO.email)).toHaveLength(1);

    await owner.page.getByRole('button', { name: '発送通知メールを送信' }).click();
    await owner.expectDone('発送通知メールを送信しました。');
    expect(shop.mail(HANAKO.email)).toHaveLength(2);
  });
});
