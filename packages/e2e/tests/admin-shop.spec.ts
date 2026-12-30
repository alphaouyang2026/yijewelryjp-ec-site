import { valueOf } from '../support/details';
import { OWNER_EMAIL } from '../support/shop';
import { expect, test } from '../support/test';

/** A real picture: one gold pixel. */
const PHOTO = {
  name: 'ring.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4ss/nPwAG9wLDHIiO7wAAAABJRU5ErkJggg==', 'base64'),
};

test('the owner adds a product with a photo and puts it on sale; a customer buys it', async ({ shop, owner, customer }) => {
  await shop.seed.categories([{ slug: 'rings', name: { ja: 'リング' }, position: 1 }]);
  const { page } = owner;

  await test.step('makes a draft', async () => {
    await owner.openSection('商品');
    await page.getByRole('link', { name: '商品を追加' }).click();
    await page.getByLabel('スラッグ（URL）').fill('star-ring');
    await page.getByRole('group', { name: '商品名' }).getByLabel('日本語（必須）').fill('星のリング');
    await page.getByRole('group', { name: '商品名' }).getByLabel('English').fill('Star Ring');
    await page.getByRole('group', { name: '説明' }).getByLabel('日本語（必須）').fill('星をかたどったリング。');
    await page.getByLabel('カテゴリー').selectOption('リング');
    const variant = page.getByRole('group', { name: '規格 1' });
    await variant.getByLabel('日本語（必須）').fill('11号');
    await variant.getByLabel('SKU').fill('STAR-11');
    await variant.getByLabel('価格（税込・円）').fill('24000');
    await variant.getByLabel('在庫数').fill('2');

    await page.getByLabel('写真を追加').setInputFiles(PHOTO);
    const photo = page.getByRole('group', { name: '写真 1' });
    await photo.getByLabel('日本語（必須）').fill('星のリングの正面');

    await page.getByRole('button', { name: '下書きとして作成' }).click();
    await owner.expectDone('商品を作成しました。');
  });

  await test.step('a draft is not on sale; listed, it is', async () => {
    const early = await customer.page.request.get(`${shop.url}/api/products/star-ring?locale=ja`);
    expect(early.status()).toBe(404);
    await page.getByRole('button', { name: '販売を開始する' }).click();
    await owner.expectDone('販売状態を変更しました。');
  });

  await test.step('the customer sees it with its photo, and buys it', async () => {
    await customer.page.goto('/categories/rings');
    await customer.page.getByRole('link', { name: /星のリング/ }).click();
    const photo = customer.page.getByRole('img', { name: '星のリングの正面' });
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await customer.buy('star-ring');
  });
});

test('the owner takes a product off sale: it leaves the shop, and a cart that has it says so', async ({ shop, owner, customer }) => {
  await shop.seed.products([{ slug: 'ring', name: { ja: '月のリング' } }]);
  await customer.addToCart('ring');

  await owner.page.goto('/admin/products/ring/edit');
  await owner.page.getByRole('button', { name: '販売を停止する' }).click();
  await owner.expectDone('販売状態を変更しました。');

  await customer.page.goto('/cart');
  await expect(customer.page.getByText('販売を終了したため、ご購入いただけません。')).toBeVisible();
  await expect(customer.page.getByRole('button', { name: 'レジに進む' })).toBeDisabled();
});

test('two owners edit a product at once: the second is told, and overwrites nothing', async ({ shop, owner, newPage }) => {
  await shop.seed.products([{ slug: 'ring', name: { ja: '月のリング' } }]);
  const second = await newPage();
  await owner.page.goto('/admin/products/ring/edit');
  await second.goto('/admin/products/ring/edit');
  // Both have the product as it is now: the page asks for it only once its files have loaded.
  await expect(second.getByLabel('在庫数')).toHaveValue('5');

  await owner.page.getByLabel('在庫数').fill('9');
  await owner.page.getByRole('button', { name: '保存する' }).click();
  await owner.expectDone('保存しました。');

  await second.getByLabel('在庫数').fill('1');
  await second.getByRole('button', { name: '保存する' }).click();
  await expect(second.getByRole('alert')).toContainText('この商品はほかの画面で変更されました。');
  await second.getByRole('button', { name: '最新の内容を読み込む' }).click();
  await expect(second.getByLabel('在庫数')).toHaveValue('9');
});

test('the owner adds and orders the categories: the shop’s navigation follows', async ({ shop, owner, customer }) => {
  await shop.seed.categories([{ slug: 'rings', name: { ja: 'リング' }, position: 1 }]);
  await owner.openSection('カテゴリー');
  const form = owner.page.getByRole('region', { name: 'カテゴリーを追加' });
  await form.getByLabel('スラッグ（URL）').fill('brooches');
  await form.getByLabel('日本語（必須）').fill('ブローチ');
  await form.getByRole('button', { name: '追加する' }).click();
  await owner.expectDone('カテゴリーを追加しました。');
  await owner.page.getByRole('button', { name: 'ブローチ を上へ' }).click();
  await owner.expectDone('並び順を保存しました。');

  await customer.page.goto('/');
  await expect(
    customer.page.getByRole('navigation', { name: 'カテゴリー', exact: true }).getByRole('link', { name: /リング|ブローチ/ }),
  ).toHaveText(['ブローチ', 'リング']);
});

test('the owner deletes a category once no product is in it: the shop no longer has it', async ({ shop, owner, customer }) => {
  await shop.seed.categories([
    { slug: 'rings', name: { ja: 'リング' }, position: 1 },
    { slug: 'brooches', name: { ja: 'ブローチ' }, position: 2 },
  ]);
  await shop.seed.products([{ slug: 'pin', name: { ja: '星のブローチ' }, status: 'draft', categorySlug: 'brooches' }]);
  const { page } = owner;
  const deleteBrooches = async () => {
    await owner.openSection('カテゴリー');
    await page.getByRole('button', { name: 'ブローチ を削除…' }).click();
    await page.getByRole('button', { name: '削除する' }).click();
  };

  await test.step('is refused while a draft is in it', async () => {
    await deleteBrooches();
    await expect(page.getByRole('alert')).toContainText('このカテゴリーには商品があるため、削除できません');
  });

  await test.step('goes through once the product has no category', async () => {
    await page.goto('/admin/products/pin/edit');
    await page.getByLabel('カテゴリー').selectOption('なし');
    await page.getByRole('button', { name: '保存する' }).click();
    await owner.expectDone('保存しました。');
    await deleteBrooches();
    await owner.expectDone('カテゴリーを削除しました。');
  });

  await customer.page.goto('/');
  await expect(
    customer.page.getByRole('navigation', { name: 'カテゴリー', exact: true }).getByRole('link', { name: /リング|ブローチ/ }),
  ).toHaveText(['リング']);
  await customer.page.goto('/categories/brooches');
  await expect(customer.page.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible();
});

test('asking to delete a category does not make the admin wider than a phone', { tag: '@mobile' }, async ({ shop, owner }) => {
  await shop.seed.categories([{ slug: 'rings', name: { ja: 'リング', zh: '戒指', en: 'Rings' }, position: 1 }]);
  const { page } = owner;
  for (const { path, start, confirm } of [
    { path: '/admin/categories', start: 'リング を削除…', confirm: '削除する' },
    { path: '/zh/admin/categories', start: '删除 戒指…', confirm: '删除' },
    { path: '/en/admin/categories', start: 'Delete Rings…', confirm: 'Delete' },
  ]) {
    await page.goto(path);
    await page.getByRole('button', { name: start }).click();
    await expect(page.getByRole('button', { name: confirm, exact: true })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test('the owner sets the shipping fee and the legal notice: the shop and the checkout follow', async ({ shop, owner, customer }) => {
  await shop.seed.products([{ slug: 'ring', name: { ja: '月のリング' }, variants: [{ priceYen: 9_000 }] }]);
  await owner.openSection('ショップ設定');
  await owner.page.getByLabel('国内送料（税込・円）').fill('650');
  await owner.page.getByLabel('送料無料になる金額（税込・円）').fill('18000');
  await owner.page.getByLabel('メールアドレス').fill('contact@yijewelry.test');
  await owner.page.getByLabel('販売業者').fill('Y&I株式会社');
  await owner.page.getByRole('button', { name: '保存する' }).click();
  await owner.expectDone('保存しました。');

  await customer.addToCart('ring');
  await expect(customer.page.getByText('¥18,000以上のご購入で、国内送料無料', { exact: true })).toBeVisible();
  await expect(customer.page.getByRole('contentinfo')).toContainText('contact@yijewelry.test');
  await customer.checkOut();
  await expect(customer.page.getByText('Total')).toHaveText('Total ¥9,650');

  await customer.page.goto('/tokushoho');
  await expect(customer.page.getByRole('row', { name: /販売業者/ })).toContainText('Y&I株式会社');
});

test('the owner writes a policy page: customers read it, and nothing in it runs', async ({ owner, customer }) => {
  await owner.openSection('ショップ設定');
  await owner.page.getByRole('region', { name: 'ポリシーページ' }).getByRole('link', { name: 'プライバシーポリシー' }).click();
  await owner.page.getByLabel('日本語（必須）').fill('# 個人情報の利用目的\n\n- 商品の発送\n\n<img src="x" onerror="document.title=\'hacked\'">');
  await owner.page.getByRole('button', { name: '保存する' }).click();
  await owner.expectDone('保存しました。');

  const { page } = customer;
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'プライバシーポリシー' }).click();
  await expect(page.getByRole('heading', { name: '個人情報の利用目的' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveText(['商品の発送']);
  await expect(page.getByRole('main').getByRole('img')).toHaveCount(0);
  await expect(page).not.toHaveTitle('hacked');
});

test('signing out ends the session: the admin’s data is closed again', async ({ owner }) => {
  // As the browser asks for it, with the cookies it has.
  const askForOrders = () => owner.page.evaluate(async () => (await fetch('/api/admin/orders')).status);
  await expect(owner.page.getByText(OWNER_EMAIL)).toBeVisible();
  expect(await askForOrders()).toBe(200);

  await owner.page.getByRole('button', { name: 'ログアウト' }).click();
  await expect(owner.page).toHaveURL('/');
  expect(await askForOrders()).toBe(401);
});

test('the owner sees how many pieces checkouts hold, until they are paid', async ({ shop, owner, customer }) => {
  await shop.seed.products([{ slug: 'ring', name: { ja: '月のリング' }, variants: [{ priceYen: 9_000, onHandStock: 4 }] }]);
  await customer.addToCart('ring');
  await customer.checkOut();
  await expect(await owner.productRow('月のリング')).toContainText('（確保中 1）');

  await customer.pay();
  await expect(valueOf(customer.page, 'ご注文状況')).toHaveText('お支払い済み');
  await expect(await owner.productRow('月のリング')).not.toContainText('確保中');
});
