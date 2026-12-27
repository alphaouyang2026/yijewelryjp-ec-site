import { valueOf } from '../support/details';
import { expect, test } from '../support/test';

test.beforeEach(async ({ shop }) => {
  await shop.seed.categories([
    { slug: 'rings', name: { ja: 'リング', en: 'Rings' }, position: 1 },
    { slug: 'necklaces', name: { ja: 'ネックレス', en: 'Necklaces' }, position: 2 },
  ]);
  await shop.seed.products([
    { slug: 'ring', name: { ja: '月のリング', en: 'Moon Ring' }, categorySlug: 'rings', variants: [{ priceYen: 12_000, onHandStock: 5 }] },
    { slug: 'necklace', name: { ja: '星のネックレス', en: 'Star Necklace' }, categorySlug: 'necklaces', variants: [{ priceYen: 8_000, onHandStock: 5 }] },
    { slug: 'sold-out', name: { ja: '完売のリング' }, categorySlug: 'rings', variants: [{ priceYen: 20_000, onHandStock: 0 }] },
    { slug: 'draft', name: { ja: '下書きのリング' }, categorySlug: 'rings', status: 'draft' },
  ]);
});

test('the products by category and by price, without drafts', { tag: '@mobile' }, async ({ customer: { page } }) => {
  const names = page.getByRole('main').getByRole('listitem').getByRole('heading');
  await page.goto('/products');
  await expect(names).toHaveCount(3);

  await page.getByRole('navigation', { name: '並び替え' }).getByRole('link', { name: '価格の安い順' }).click();
  await expect(names).toHaveText(['星のネックレス', '月のリング', '完売のリング']);

  await page.goto('/categories/rings?sort=price_desc');
  await expect(names).toHaveText(['完売のリング', '月のリング']);

  await page.goto('/products/draft');
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible();
});

test('a shared link opens in its language, and switching stays on the page', async ({ customer: { page } }) => {
  await page.goto('/en/categories/rings?sort=price_asc');
  await expect(page.getByRole('heading', { level: 1, name: 'Rings' })).toBeVisible();
  // Without an English name, the Japanese one.
  await expect(page.getByRole('main').getByRole('listitem').getByRole('heading')).toHaveText(['Moon Ring', '完売のリング']);

  await page.getByRole('link', { name: '日本語' }).click();
  await expect(page).toHaveURL('/categories/rings?sort=price_asc');
  await expect(page.getByRole('heading', { level: 1, name: 'リング' })).toBeVisible();
});

test('the cart is still there after the browser is closed, and lines can be removed', async ({ customer, newPage }) => {
  await customer.addToCart('ring');
  await customer.addToCart('necklace');
  // A browser reopened later has the cookies the first one kept.
  const reopened = await newPage();
  await reopened.context().addCookies((await customer.page.context().cookies()).filter(({ expires }) => expires > 0));

  await reopened.goto('/cart');
  await expect(reopened.getByRole('link', { name: 'カート（2点）' })).toBeVisible();
  await expect(valueOf(reopened, '送料')).toHaveText('無料');
  await expect(valueOf(reopened, '合計（税込）')).toHaveText('¥20,000');

  await reopened.getByRole('button', { name: /^月のリング.*を削除$/ }).click();
  await expect(valueOf(reopened, '合計（税込）')).toHaveText('¥8,800');
});

test('the cart tells of a price the owner changed, and charges the new one', async ({ customer, owner }) => {
  await customer.addToCart('ring');

  await owner.page.goto('/admin/products/ring/edit');
  await owner.page.getByLabel('価格（税込・円）').fill('13000');
  await owner.page.getByRole('button', { name: '保存する' }).click();
  await owner.expectDone('保存しました。');

  await customer.page.goto('/cart');
  await expect(customer.page.getByText('価格が変更されました（変更前 ¥12,000）。')).toBeVisible();
  await customer.checkOut();
  await expect(customer.page.getByText('Total')).toHaveText('Total ¥13,800');
});

test('no page is wider than a phone', { tag: '@mobile' }, async ({ customer }) => {
  const { page } = customer;
  await customer.addToCart('ring');
  for (const path of ['/', '/products', '/products/ring', '/cart', '/tokushoho']) {
    await page.goto(path);
    await expect(page.getByRole('contentinfo')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});
