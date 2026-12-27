import { JSDOM } from 'jsdom';
import { beforeAll, describe, expect, test } from 'vitest';
import { editPolicy } from './support/store-settings';
import { ORIGIN, useTestApi } from './support/test-api';

/** A page's HTML as a crawler reads it, without running its scripts. */
async function read(response: Response) {
  const { document } = new JSDOM(await response.text()).window;
  const attribute = (selector: string, name: string) => document.querySelector(selector)?.getAttribute(name) ?? null;
  return {
    document,
    lang: document.documentElement.lang,
    title: document.title,
    canonical: attribute('link[rel="canonical"]', 'href'),
    alternates: Object.fromEntries(
      [...document.querySelectorAll('link[rel="alternate"]')].map((link) => [
        link.getAttribute('hreflang'),
        link.getAttribute('href'),
      ]),
    ),
    meta: (name: string) => attribute(`meta[name="${name}"], meta[property="${name}"]`, 'content'),
    data: JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? 'null') as unknown,
  };
}

describe('pages', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'rings', position: 1, name: { ja: 'リング', zh: '戒指', en: 'Rings' } },
      { slug: 'necklaces', position: 2, name: { ja: 'ネックレス' } },
    ]);
    await api.seed.catalog.products([
      {
        slug: 'moon-ring',
        name: { ja: '月のリング', en: 'Moon Ring' },
        description: { ja: '月をかたどった\nリングです。', en: 'A ring shaped like the moon.' },
        materials: { ja: 'K18', en: '18K gold' },
        categorySlug: 'rings',
        photos: [
          { key: 'images/products/moon-1.jpg', alt: { ja: '正面', en: 'The front' } },
          { key: 'images/products/moon-2.jpg', alt: { ja: '横' } },
        ],
        variants: [
          { sku: 'M-9', label: { ja: '9号', en: 'Size 9' }, priceYen: 24_000, onHandStock: 5 },
          { sku: 'M-11', label: { ja: '11号', en: 'Size 11' }, priceYen: 26_000, onHandStock: 1 },
          { sku: 'M-13', label: { ja: '13号', en: 'Size 13' }, priceYen: 26_000, onHandStock: 2, reservedStock: 2 },
        ],
      },
      { slug: 'plain-ring', name: { ja: '無地のリング' }, variants: [{ priceYen: 9_000 }] },
      { slug: 'draft-ring', status: 'draft' },
      { slug: 'old-ring', status: 'archived' },
    ]);
  });

  test('a product’s page has its name, price and photo for link previews', async () => {
    const res = await api.page('/products/moon-ring');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=30');
    const page = await read(res);
    expect(page.lang).toBe('ja');
    expect(page.title).toBe('月のリング | Y&I Jewelry');
    expect(page.meta('description')).toBe('¥24,000〜（税込） 月をかたどった リングです。');
    expect(page.meta('og:type')).toBe('product');
    expect(page.meta('og:title')).toBe('月のリング | Y&I Jewelry');
    expect(page.meta('og:description')).toBe(page.meta('description'));
    expect(page.meta('og:url')).toBe(`${ORIGIN}/products/moon-ring`);
    expect(page.meta('og:image')).toBe(`${ORIGIN}/images/products/moon-1.jpg`);
    expect(page.meta('og:image:alt')).toBe('正面');
    expect(page.meta('twitter:card')).toBe('summary_large_image');
    expect(page.document.querySelectorAll('title, meta[property="og:image"]')).toHaveLength(2);
    // The React app still starts.
    expect(page.document.querySelector('#root')).not.toBeNull();
    expect(page.document.querySelector('script[type="module"]')?.getAttribute('src')).toBe('/assets/index-abc123.js');
  });

  test('a product’s structured data has each size’s price in yen and stock status', async () => {
    const page = await read(await api.page('/en/products/moon-ring'));

    const url = `${ORIGIN}/en/products/moon-ring`;
    const offer = { '@type': 'Offer', priceCurrency: 'JPY', url };
    expect(page.data).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Moon Ring',
      description: 'A ring shaped like the moon.',
      url,
      image: [`${ORIGIN}/images/products/moon-1.jpg`, `${ORIGIN}/images/products/moon-2.jpg`],
      category: 'Rings',
      material: '18K gold',
      brand: { '@type': 'Brand', name: 'Y&I Jewelry' },
      offers: [
        { ...offer, name: 'Size 9', sku: 'M-9', price: 24_000, availability: 'https://schema.org/InStock' },
        { ...offer, name: 'Size 11', sku: 'M-11', price: 26_000, availability: 'https://schema.org/LimitedAvailability' },
        { ...offer, name: 'Size 13', sku: 'M-13', price: 26_000, availability: 'https://schema.org/OutOfStock' },
      ],
    });
  });

  test('a product without photos is shared with the logo', async () => {
    const page = await read(await api.page('/products/plain-ring'));

    expect(page.meta('og:image')).toBe(`${ORIGIN}/assets/logo-abc123.jpg`);
    expect(page.meta('twitter:card')).toBe('summary');
    expect(page.meta('description')).toMatch(/^¥9,000（税込） /);
    expect(page.data).not.toHaveProperty('image');
  });

  test.each(['/products/draft-ring', '/products/old-ring', '/products/none', '/categories/none', '/no/such/page', '/products/%E0%A4%A'])(
    '%s is not found: a 404 that is not cached and not for search engines',
    async (path) => {
      const res = await api.page(path);

      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const page = await read(res);
      expect(page.title).toBe('ページが見つかりません | Y&I Jewelry');
      expect(page.meta('robots')).toBe('noindex');
      expect(page.canonical).toBeNull();
    },
  );

  test.each([
    { path: '/categories/rings', lang: 'ja', title: 'リング | Y&I Jewelry', ogLocale: 'ja_JP' },
    { path: '/zh/categories/rings', lang: 'zh-Hans', title: '戒指 | Y&I Jewelry', ogLocale: 'zh_CN' },
    { path: '/en/categories/rings', lang: 'en', title: 'Rings | Y&I Jewelry', ogLocale: 'en_US' },
  ])('$path is in its URL’s locale, and names itself and the other two', async ({ path, lang, title, ogLocale }) => {
    // The order of the list, or a slash at the end, makes no other page.
    const page = await read(await api.page(`${path}/?sort=price_asc`));

    expect(page.lang).toBe(lang);
    expect(page.title).toBe(title);
    expect(page.meta('og:title')).toBe(title);
    expect(page.meta('description')).toContain(title.split(' ')[0]);
    expect(page.meta('og:locale')).toBe(ogLocale);
    expect(page.canonical).toBe(`${ORIGIN}${path}`);
    expect(page.alternates).toEqual({
      ja: `${ORIGIN}/categories/rings`,
      'zh-Hans': `${ORIGIN}/zh/categories/rings`,
      en: `${ORIGIN}/en/categories/rings`,
      'x-default': `${ORIGIN}/categories/rings`,
    });
  });

  test.each([
    { path: '/', canonical: '/' },
    { path: '/zh', canonical: '/zh/' },
    { path: '/en/', canonical: '/en/' },
  ])('the home page at $path', async ({ path, canonical }) => {
    const page = await read(await api.page(path));

    expect(page.title).toBe('Y&I Jewelry');
    expect(page.meta('description')).toContain('Y&I Jewelry');
    expect(page.canonical).toBe(`${ORIGIN}${canonical}`);
    expect(page.meta('og:image')).toBe(`${ORIGIN}/assets/logo-abc123.jpg`);
    expect(page.meta('robots')).toBeNull();
  });

  test.each(['/cart', '/zh/cart', '/checkout/complete?order=1&token=secret', '/orders/1?token=secret', '/admin', '/en/admin/orders'])(
    '%s has the default title and is not for search engines',
    async (path) => {
      const res = await api.page(path);

      expect(res.status).toBe(200);
      const html = await res.clone().text();
      expect(html).not.toContain('secret');
      const page = await read(res);
      expect(page.title).toBe('Y&I Jewelry');
      expect(page.meta('robots')).toBe('noindex');
      expect(page.canonical).toBeNull();
    },
  );

  test('the owner’s text cannot break out of the page', async () => {
    const name = `"><script>alert('x')</script> $& $'`;
    await api.seed.catalog.products([
      { slug: 'odd-ring', name: { ja: name }, description: { ja: '</script><script>alert(1)</script>' } },
    ]);

    const page = await read(await api.page('/products/odd-ring'));

    expect(page.title).toBe(`${name} | Y&I Jewelry`);
    expect(page.meta('og:title')).toBe(`${name} | Y&I Jewelry`);
    expect(page.data).toMatchObject({ name, description: '</script><script>alert(1)</script>' });
    expect(page.document.querySelectorAll('script')).toHaveLength(2);
    await api.seed.catalog.products([{ slug: 'odd-ring', status: 'draft' }]);
  });

  test('a long description is cut', async () => {
    await api.seed.catalog.products([{ slug: 'draft-ring', description: { ja: 'あ'.repeat(500) } }]);

    const description = (await read(await api.page('/products/draft-ring'))).meta('description') ?? '';

    expect(description).toHaveLength(120);
    expect(description).toMatch(/^¥10,000（税込） あ+…$/);
    await api.seed.catalog.products([{ slug: 'draft-ring', status: 'draft' }]);
  });

  test('the sitemap lists the home page, categories, listed products and written policy pages, in each locale', async () => {
    await editPolicy(await api.owner(), 'privacy', { ja: '個人情報の取り扱い' });

    const res = await api.page('/sitemap.xml');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/xml/);
    const { document } = new JSDOM(await res.text(), { contentType: 'application/xml' }).window;
    const urls = [...document.querySelectorAll('url')];
    const pages = ['/', '/categories/rings', '/categories/necklaces', '/products/moon-ring', '/products/plain-ring', '/privacy'];
    expect(urls.map((url) => url.querySelector('loc')?.textContent).sort()).toEqual(
      pages.flatMap((path) => [path, `/zh${path}`, `/en${path}`].map((localized) => `${ORIGIN}${localized}`)).sort(),
    );
    for (const url of urls) {
      expect([...url.getElementsByTagName('xhtml:link')].map((link) => link.getAttribute('hreflang'))).toEqual([
        'ja',
        'zh-Hans',
        'en',
        'x-default',
      ]);
    }
  });

  test('robots.txt keeps crawlers out of the private pages, but not the API the pages read, and names the sitemap', async () => {
    const res = await api.page('/robots.txt');

    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    const lines = (await res.text()).split('\n');
    for (const path of ['/admin', '/cart', '/checkout', '/orders', '/zh/cart', '/en/orders']) {
      expect(lines).toContain(`Disallow: ${path}`);
    }
    expect(lines).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(lines.filter((line) => line.includes('/api'))).toEqual([]);
    expect(res.headers.get('x-robots-tag')).toBeNull();
  });

  test('the API is still at /api, and an unknown path there is no page', async () => {
    expect((await api.page('/api/health')).status).toBe(200);
    const res = await api.page('/api/none');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).not.toMatch(/html/);
  });
});

describe('while the database cannot be reached', () => {
  const api = useTestApi({ withTable: false });

  test('the plain shell is sent, so React can show its error page, and the failure is logged', async () => {
    const res = await api.page('/products/moon-ring');

    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await read(res)).document.querySelector('#root')).not.toBeNull();
    expect(api.logger.fieldsOf('request_failed')).toMatchObject([{ method: 'GET', path: '/products/moon-ring' }]);
  });
});

describe('on staging', () => {
  const api = useTestApi({ withTable: false, indexed: false });

  test('no page is for search engines', async () => {
    expect((await api.page('/')).headers.get('x-robots-tag')).toBe('noindex');
    expect((await api.page('/products')).headers.get('x-robots-tag')).toBe('noindex');
  });
});
