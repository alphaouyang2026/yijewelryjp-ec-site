import type { Page } from '@playwright/test';
import { expect, test } from '../support/test';

test.beforeEach(async ({ shop }) => {
  await shop.seed.categories([{ slug: 'rings', name: { ja: 'リング', zh: '戒指', en: 'Rings' }, position: 1 }]);
  await shop.seed.products([
    { slug: 'ring', name: { ja: '月のリング', en: 'Moon Ring' }, categorySlug: 'rings', variants: [{ priceYen: 12_000 }] },
    { slug: 'draft', status: 'draft' },
  ]);
});

/** The title in the HTML the server sends, which crawlers read without running React. */
async function sentTitle(page: Page, path: string) {
  const html = await (await page.request.get(path)).text();
  return page.evaluate((text) => new DOMParser().parseFromString(text, 'text/html').title, html);
}

test('each page’s HTML has the title React gives it', async ({ customer: { page } }) => {
  const pages = ['/', '/products', '/categories/rings', '/products/ring', '/tokushoho', '/privacy', '/terms', '/shipping-returns', '/products/draft', '/none'];
  await page.goto('/');
  for (const path of pages.flatMap((page) => [page, `/zh${page}`, `/en${page}`])) {
    const title = await sentTitle(page, path);
    await page.goto(path);
    await expect(page.getByRole('contentinfo')).toBeVisible();
    // React's own title comes before the one in the HTML, so both are there to compare.
    const titles = await page.locator('head > title').allTextContents();
    expect(titles, path).toEqual([title, title]);
  }
});

test('moving on from a shared link changes the title, and drops the canonical URL browsers share', async ({ customer: { page }, shop }) => {
  const canonical = page.locator('link[rel="canonical"]');
  const response = await page.goto('/en/categories/rings');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('Rings | Y&I Jewelry');
  await expect(canonical).toHaveAttribute('href', `${shop.url}/en/categories/rings`);

  await page.getByRole('main').getByRole('link', { name: /Moon Ring/ }).click();
  await expect(page).toHaveTitle('Moon Ring | Y&I Jewelry');
  await expect(canonical).toHaveCount(0);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);

  await page.reload();
  await expect(canonical).toHaveAttribute('href', `${shop.url}/en/products/ring`);
});

test('a draft’s page is a 404, and shows as one', async ({ customer: { page } }) => {
  const response = await page.goto('/products/draft');

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible();
});
