import { HANAKO } from '../support/customer';
import { valueOf } from '../support/details';
import { OWNER_EMAIL } from '../support/shop';
import { expect, test } from '../support/test';

const MOON_RING = {
  slug: 'moon-ring',
  name: { ja: '三日月のリング', zh: '新月戒指' },
  categorySlug: 'rings',
  variants: [
    { sku: 'moon-7', label: { ja: '7号' }, priceYen: 9_800, onHandStock: 3 },
    { sku: 'moon-9', label: { ja: '9号' }, priceYen: 9_900, onHandStock: 3 },
  ],
};

test.beforeEach(async ({ shop }) => {
  await shop.seed.categories([{ slug: 'rings', name: { ja: 'リング', zh: '戒指' }, position: 1 }]);
  await shop.seed.products([MOON_RING]);
});

test('a customer finds a ring, buys two, and follows the order from the email', { tag: '@mobile' }, async ({ shop, customer }) => {
  const { page } = customer;
  await test.step('finds the ring by its category', async () => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'カテゴリー', exact: true }).getByRole('link', { name: 'リング' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'リング' })).toBeVisible();
    await page.getByRole('link', { name: /三日月のリング/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: '三日月のリング' })).toBeVisible();
  });

  await test.step('chooses a size and puts it into the cart', async () => {
    await page.getByText('9号', { exact: true }).click();
    await expect(page.getByText('¥9,900')).toBeVisible();
    await page.getByRole('button', { name: 'カートに入れる' }).click();
    await page.getByRole('status').getByRole('link', { name: 'カートを見る' }).click();
  });

  await test.step('takes two: the amounts follow', async () => {
    await expect(valueOf(page, '合計（税込）')).toHaveText('¥10,700');
    await page.getByRole('button', { name: '数量を増やす' }).click();
    await expect(valueOf(page, '小計')).toHaveText('¥19,800');
    await expect(valueOf(page, '送料')).toHaveText('¥800');
    await expect(valueOf(page, '合計（税込）')).toHaveText('¥20,600');
    await expect(page.getByText('あと¥200のご購入で送料無料')).toBeVisible();
  });

  await test.step('is charged the same on the payment page, and pays', async () => {
    await page.getByRole('button', { name: 'レジに進む' }).click();
    await expect(page.getByRole('list', { name: 'Order' }).getByRole('listitem')).toHaveText([
      '三日月のリング / 9号 / ¥9,900 × 2',
      '送料 / ¥800',
    ]);
    await expect(page.getByText('Total')).toHaveText('Total ¥20,600');
    await customer.pay();
  });

  const orderNumber = customer.orderNumber();
  await test.step('sees the order paid, and the cart empty', async () => {
    await expect(valueOf(page, '注文番号')).toHaveText(orderNumber);
    await expect(valueOf(page, 'ご注文状況')).toHaveText('お支払い済み');
    await expect(page.getByRole('link', { name: 'カート', exact: true })).toBeVisible();
  });

  await test.step('the customer and the owner each get one email', async () => {
    expect(shop.mail(HANAKO.email).map(({ subject }) => subject)).toEqual([
      `【Y&I Jewelry】ご注文ありがとうございます（ご注文番号 ${orderNumber}）`,
    ]);
    expect(shop.mail(OWNER_EMAIL).map(({ subject }) => subject)).toEqual([
      `【新規注文】ご注文番号 ${orderNumber}（合計 ¥20,600）`,
    ]);
  });

  await test.step('opens the order from the email', async () => {
    await customer.openOrderFromEmail();
    await expect(page.getByRole('heading', { level: 1, name: 'ご注文内容' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: '三日月のリング' })).toContainText('9号');
    await expect(valueOf(page, '合計')).toHaveText('¥20,600（うち消費税 ¥1,872）');
    await expect(page.getByRole('region', { name: 'お届け先' })).toContainText('東京都渋谷区神宮前1-2-3');
    await expect(page.getByRole('region', { name: 'お届け先' })).toContainText('山田 花子 様');
  });
});

test('a customer who shops in Chinese stays in Chinese, up to the email', async ({ shop, customer }) => {
  const { page } = customer;
  await page.goto('/products/moon-ring');
  await page.getByRole('navigation', { name: '言語' }).getByRole('link', { name: '中文' }).click();
  await expect(page).toHaveURL('/zh/products/moon-ring');
  await expect(page.getByRole('heading', { level: 1, name: '新月戒指' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans');

  await page.getByRole('button', { name: '加入购物车' }).click();
  await page.getByRole('status').getByRole('link').click();
  await page.getByRole('button', { name: '去结账' }).click();
  // No Chinese size was entered: the Japanese one is shown.
  await expect(page.getByRole('list', { name: 'Order' }).getByRole('listitem')).toHaveText([
    '新月戒指 / 7号 / ¥9,800 × 1',
    '运费 / ¥800',
  ]);
  await customer.pay();

  await expect(page).toHaveURL(/\/zh\/checkout\/complete\?/);
  await expect(valueOf(page, '订单状态')).toHaveText('已付款');
  expect(shop.mail(HANAKO.email)[0]?.subject).toBe(`【Y&I Jewelry】感谢您的订购（订单号 ${customer.orderNumber()}）`);
  await customer.openOrderFromEmail();
  await expect(page).toHaveURL(/\/zh\/orders\//);
  await expect(page.getByRole('heading', { level: 1, name: '您的订单' })).toBeVisible();
});

test('Stripe reports the payment late: the thank-you page waits, then says it is paid', async ({ shop, customer }) => {
  shop.stripe.holdEvents();
  await customer.addToCart('moon-ring');
  await customer.checkOut();
  await customer.pay();

  const status = valueOf(customer.page, 'ご注文状況');
  await expect(status).toHaveText('確認中');
  expect(shop.mail(HANAKO.email)).toEqual([]);

  await shop.stripe.deliverEvents();
  // The page asks again by itself.
  await expect(status).toHaveText('お支払い済み');
  await expect(customer.page.getByRole('link', { name: 'カート', exact: true })).toBeVisible();
  expect(shop.mail(HANAKO.email)).toHaveLength(1);
});

test('only the link with its token opens an order', async ({ customer, otherCustomer }) => {
  const orderNumber = await customer.buy('moon-ring');

  await otherCustomer.page.goto(`/orders/${orderNumber}?token=guessed`);
  await expect(otherCustomer.page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible();
  await expect(otherCustomer.page.getByText('山田 花子')).toBeHidden();
});
