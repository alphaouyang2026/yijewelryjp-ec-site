import { assert, beforeEach, describe, expect, test } from 'vitest';
import { checkedOut, deliver, fill, type Api } from './support/shopping';
import { adminSettings, editSettings, saveSettings } from './support/store-settings';
import { useTestApi } from './support/test-api';

const TOKUSHOHO = {
  sellerName: 'Y&I株式会社',
  representative: '山田 太郎',
  address: '〒150-0001\n東京都渋谷区神宮前1-2-3',
  phone: '03-1234-5678',
  extraCharges: 'なし',
  paymentMethods: 'クレジットカード、Apple Pay、Google Pay',
  paymentTiming: 'ご注文時',
  deliveryTiming: 'お支払い後3営業日以内に発送',
  returns: '商品到着後7日以内にご連絡ください。',
};

async function storeInfo(api: Api) {
  const res = await api.client().api.store.$get();
  assert(res.status === 200);
  return res.json();
}

/** The tokushoho notice as [heading, text] pairs. */
async function tokushoho(api: Api) {
  const res = await api.client().api.tokushoho.$get();
  assert(res.status === 200);
  return (await res.json()).items.map(({ heading, text }) => [heading, text]);
}

describe('before the owner saves any settings', () => {
  const api = useTestApi();

  test('the store shows the configured shipping rates and no contact email, cached for about a minute', async () => {
    const res = await api.client().api.store.$get();

    expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=30');
    expect(await res.json()).toEqual({ shippingFeeYen: 800, freeShippingThresholdYen: 20_000, contactEmail: null });
  });

  test('the tokushoho notice and the policy pages are cached as long', async () => {
    for (const path of ['/api/tokushoho', '/api/policies/terms?locale=ja']) {
      const res = await api.request(path);
      expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=30');
    }
  });

  test('the tokushoho notice has only what the site states by itself', async () => {
    expect(await tokushoho(api)).toEqual([
      ['販売価格', '各商品ページに税込価格で表示'],
      ['送料', '日本国内一律 ¥800（税込）。¥20,000（税込）以上のご購入で送料無料'],
    ]);
  });

  test('the admin shows them at version 0, with everything the notice still lacks', async () => {
    const settings = await adminSettings(await api.owner());

    expect(settings).toMatchObject({
      shippingFeeYen: 800,
      freeShippingThresholdYen: 20_000,
      contactEmail: '',
      ownerNoticeLocale: 'ja',
      version: 0,
    });
    expect(settings.missingFromTokushoho).toEqual([...Object.keys(TOKUSHOHO), 'contactEmail']);
  });
});

describe('saving the settings', () => {
  const api = useTestApi();

  test('what the owner saves shows in the store and in the notice, whose empty items are left out', async () => {
    const saved = await saveSettings(api, {
      shippingFeeYen: 1_000,
      freeShippingThresholdYen: 30_000,
      contactEmail: ' contact@yijewelry.test ',
      tokushoho: { ...TOKUSHOHO, returns: '  ' },
    });

    expect(saved).toMatchObject({ contactEmail: 'contact@yijewelry.test', missingFromTokushoho: ['returns'], version: 1 });
    expect(await adminSettings(await api.owner())).toEqual(saved);
    expect(await storeInfo(api)).toEqual({
      shippingFeeYen: 1_000,
      freeShippingThresholdYen: 30_000,
      contactEmail: 'contact@yijewelry.test',
    });
    expect(await tokushoho(api)).toEqual([
      ['販売業者', 'Y&I株式会社'],
      ['運営統括責任者', '山田 太郎'],
      ['所在地', '〒150-0001\n東京都渋谷区神宮前1-2-3'],
      ['電話番号', '03-1234-5678'],
      ['メールアドレス', 'contact@yijewelry.test'],
      ['販売価格', '各商品ページに税込価格で表示'],
      ['送料', '日本国内一律 ¥1,000（税込）。¥30,000（税込）以上のご購入で送料無料'],
      ['商品代金以外の必要料金', 'なし'],
      ['支払方法', 'クレジットカード、Apple Pay、Google Pay'],
      ['支払時期', 'ご注文時'],
      ['引渡時期', 'お支払い後3営業日以内に発送'],
    ]);
  });

  test('invalid fields are refused one by one, and nothing is saved', async () => {
    const owner = await api.owner();
    const before = await adminSettings(owner);

    const res = await editSettings(owner, {
      shippingFeeYen: 1.5,
      freeShippingThresholdYen: 100_000_000,
      contactEmail: 'not an email',
      tokushoho: { ...TOKUSHOHO, address: 'あ'.repeat(1_001) },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_input',
      fields: [
        { path: 'shippingFeeYen', code: 'non_negative_integer' },
        { path: 'freeShippingThresholdYen', code: 'amount_too_high' },
        { path: 'contactEmail', code: 'invalid_email' },
        { path: 'tokushoho.address', code: 'too_long' },
      ],
    });
    expect(await adminSettings(owner)).toEqual(before);
  });

  test('an amount that is no number is refused as such, not as missing', async () => {
    const owner = await api.owner();

    const res = await editSettings(owner, {
      shippingFeeYen: '1,000' as unknown as number,
      freeShippingThresholdYen: Number.NaN,
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_input',
      fields: [
        { path: 'shippingFeeYen', code: 'non_negative_integer' },
        { path: 'freeShippingThresholdYen', code: 'required' },
      ],
    });
  });

  test('a change made from an outdated version is refused, for the first save too', async () => {
    const owner = await api.owner();
    const { version } = await saveSettings(api, { shippingFeeYen: 900 });

    const outdated = await editSettings(owner, { shippingFeeYen: 100, version: version - 1 });
    const asIfFirst = await editSettings(owner, { shippingFeeYen: 100, version: 0 });

    expect(outdated.status).toBe(409);
    expect(await outdated.json()).toEqual({ error: 'stale_version' });
    expect(asIfFirst.status).toBe(409);
    expect((await storeInfo(api)).shippingFeeYen).toBe(900);
  });
});

describe('the shipping rates the owner saves', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api.seed.catalog.products([
      { slug: 'moon-ring', variants: [{ sku: 'moon-ring-9', priceYen: 9_000, onHandStock: 50 }] },
    ]);
  });

  /** The shipping, and what is left to free shipping, of a cart with `quantity` rings of ¥9,000. */
  async function cartWith(quantity: number) {
    const client = api.client();
    await fill(client, ['moon-ring', 'moon-ring-9', quantity]);
    const res = await client.api.cart.$get({ query: { locale: 'ja' } });
    assert(res.status === 200);
    const { shippingYen, freeShippingRemainingYen } = await res.json();
    return { shippingYen, freeShippingRemainingYen };
  }

  /** The shipping of a paid order of `quantity` rings of ¥9,000: what the payment charged, and what the order says. */
  async function orderedWith(quantity: number) {
    const { client, order, token, session } = await checkedOut(api, { lines: [['moon-ring', 'moon-ring-9', quantity]] });
    await deliver(api, api.payments.pay(session.id));
    const res = await client.api.orders[':orderId'].$get({ param: { orderId: order }, query: { token, locale: 'ja' } });
    assert(res.status === 200);
    return { charged: session.request.shippingFee.yen, ordered: (await res.json()).shippingYen };
  }

  test('apply to the cart, free exactly from the threshold, and to the order checkout creates', async () => {
    await saveSettings(api, { shippingFeeYen: 650, freeShippingThresholdYen: 18_000 });

    expect(await cartWith(1)).toEqual({ shippingYen: 650, freeShippingRemainingYen: 9_000 });
    expect(await cartWith(2)).toEqual({ shippingYen: 0, freeShippingRemainingYen: 0 });
    expect(await orderedWith(1)).toEqual({ charged: 650, ordered: 650 });
    expect(await orderedWith(2)).toEqual({ charged: 0, ordered: 0 });
  });

  test.each([
    { why: 'a threshold of 0', rates: { shippingFeeYen: 650, freeShippingThresholdYen: 0 } },
    { why: 'a fee of 0', rates: { shippingFeeYen: 0, freeShippingThresholdYen: 18_000 } },
  ])('$why makes shipping always free, and the store never asks to buy more for it', async ({ rates }) => {
    await saveSettings(api, rates);

    expect(await cartWith(1)).toEqual({ shippingYen: 0, freeShippingRemainingYen: 0 });
    expect((await storeInfo(api)).freeShippingThresholdYen).toBe(0);
    expect(await tokushoho(api)).toContainEqual(['送料', '日本国内送料無料']);
  });
});
