import { screen, within } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { emptyHomeData, mockApi } from '../../../test/api-mocks';
import { linkTexts } from '../../../test/queries';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/server';

beforeEach(() => {
  server.use(mockApi.home({ ...emptyHomeData, categories: [{ slug: 'ring', name: 'リング' }] }));
});

const updatedAt = '2026-12-24T01:00:00.000Z';

test('a policy page shows its text, asked for in the page’s locale, in the store’s frame', async () => {
  const requests: URL[] = [];
  server.use(
    mockApi.policyPage(
      'privacy',
      { html: '<h2>第1条</h2><p>個人情報の<strong>取り扱い</strong></p>', contentLocale: 'ja', translated: false, updatedAt },
      requests,
    ),
  );

  renderRoute('/privacy');

  expect(await screen.findByRole('heading', { level: 1, name: 'プライバシーポリシー' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: '第1条' })).toBeInTheDocument();
  expect(screen.getByText('取り扱い').tagName).toBe('STRONG');
  expect(screen.queryByRole('link', { name: '日本語版を見る' })).not.toBeInTheDocument();
  expect(requests.map((url) => url.searchParams.get('locale'))).toEqual(['ja']);
  expect(linkTexts(screen.getByRole('navigation', { name: 'カテゴリー' }))).toEqual(['新作', 'リング']);
  const guide = screen.getByRole('navigation', { name: 'ご利用案内' });
  expect(linkTexts(guide)).toHaveLength(4);
  expect(within(guide).getByRole('link', { current: 'page' })).toHaveTextContent('プライバシーポリシー');
});

test('a translated policy page says that the Japanese version prevails, and links to it', async () => {
  server.use(
    mockApi.policyPage('terms', { html: '<p>Our terms</p>', contentLocale: 'en', translated: true, updatedAt }),
  );

  renderRoute('/en/terms');

  expect(await screen.findByRole('heading', { level: 1, name: 'Terms of Use' })).toBeInTheDocument();
  expect(screen.getByText('Our terms').closest('[lang]')).toHaveAttribute('lang', 'en');
  expect(screen.getByText(/The Japanese version prevails/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'See the Japanese version' })).toHaveAttribute('href', '/terms');
});

test('without a translation, the Japanese text shows, marked as Japanese', async () => {
  server.use(
    mockApi.policyPage('shipping-returns', { html: '<p>配送について</p>', contentLocale: 'ja', translated: false, updatedAt }),
  );

  renderRoute('/zh/shipping-returns');

  expect(await screen.findByRole('heading', { level: 1, name: '配送与退换货' })).toBeInTheDocument();
  expect(screen.getByText('配送について').closest('[lang]')).toHaveAttribute('lang', 'ja');
  expect(screen.queryByText(/以日语版为准/)).not.toBeInTheDocument();
});

test('a policy page the owner has not written says it is being prepared', async () => {
  server.use(mockApi.policyPage('privacy', { html: null, contentLocale: 'ja', translated: false, updatedAt: null }));

  renderRoute('/privacy');

  expect(await screen.findByText('ただいま準備中です。')).toBeInTheDocument();
});

test('the tokushoho notice is in Japanese on an English page, its email a link', async () => {
  server.use(
    mockApi.tokushoho({
      items: [
        { item: 'sellerName', heading: '販売業者', text: 'Y&I株式会社' },
        { item: 'contactEmail', heading: 'メールアドレス', text: 'contact@yijewelry.test' },
        { item: 'price', heading: '販売価格', text: '各商品ページに税込価格で表示' },
      ],
    }),
  );

  renderRoute('/en/tokushoho');

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Notice under the Act on Specified Commercial Transactions' }),
  ).toBeInTheDocument();
  const table = screen.getByRole('table');
  expect(table).toHaveAttribute('lang', 'ja');
  expect(within(table).getByRole('row', { name: '販売業者 Y&I株式会社' })).toBeInTheDocument();
  expect(within(table).getByRole('link', { name: 'contact@yijewelry.test' })).toHaveAttribute(
    'href',
    'mailto:contact@yijewelry.test',
  );
});
