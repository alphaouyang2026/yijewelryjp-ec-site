import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { emptyHomeData, mockApi } from '../../../test/api-mocks';
import { linkTexts } from '../../../test/queries';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/server';

beforeEach(() => {
  server.use(mockApi.home(emptyHomeData));
});

afterEach(() => {
  vi.useRealTimers();
});

test('/ is the home page in Japanese', async () => {
  renderRoute('/');

  expect(await screen.findByRole('region', { name: '新作' })).toBeInTheDocument();
  expect(document.documentElement).toHaveAttribute('lang', 'ja');
});

const pictured = {
  ...emptyHomeData,
  categories: [
    { slug: 'rings', name: 'リング' },
    // One the owner added, for which the site has no picture: it gets no slide.
    { slug: 'brooches', name: 'ブローチ' },
    { slug: 'necklaces', name: 'ネックレス' },
  ],
};

/** The link of the slide in view: the others are inert. */
function slideLink() {
  const slides = within(screen.getByRole('region', { name: 'メインビジュアル' })).getAllByRole('listitem', { hidden: true });
  const inView = slides.filter((slide) => !slide.hasAttribute('inert'));
  expect(inView).toHaveLength(1);
  return within(inView[0]!).getByRole('link');
}

test('the main visual moves through the collection and the pictured categories by itself, and starts over', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server.use(mockApi.home(pictured));
  renderRoute('/');
  await screen.findByRole('region', { name: 'メインビジュアル' });
  await act(async () => {}); // The first slide's time has begun.

  expect(slideLink()).toHaveAttribute('href', '/products');
  act(() => vi.advanceTimersByTime(6_000));
  expect(slideLink()).toHaveAttribute('href', '/categories/rings');
  act(() => vi.advanceTimersByTime(6_000));
  expect(slideLink()).toHaveAttribute('href', '/categories/necklaces');
  act(() => vi.advanceTimersByTime(6_000));
  expect(slideLink()).toHaveAttribute('href', '/products');
});

test('customers choose a slide by its mark, and stop the slides', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  server.use(mockApi.home(pictured));
  renderRoute('/');

  await user.click(await screen.findByRole('button', { name: '3枚目を表示' }));
  expect(slideLink()).toHaveAttribute('href', '/categories/necklaces');
  expect(screen.getByRole('button', { name: '3枚目を表示' })).toHaveAttribute('aria-current', 'true');

  await user.click(screen.getByRole('button', { name: '自動再生を止める' }));
  await user.unhover(screen.getByRole('button', { name: '自動再生を始める' }));
  act(() => vi.advanceTimersByTime(20_000));
  expect(slideLink()).toHaveAttribute('href', '/categories/necklaces');
});

test('header shows the Y&I Jewelry logo, linking to the home page', async () => {
  renderRoute('/');

  const header = await screen.findByRole('banner');
  const homeLink = within(header).getByRole('link', { name: 'Y&I Jewelry' });
  expect(homeLink).toHaveAttribute('href', '/');
  expect(within(homeLink).getByRole('img', { name: 'Y&I Jewelry' })).toBeInTheDocument();
});

test('header navigation lists new arrivals and the categories from the API', async () => {
  server.use(
    mockApi.home({
      ...emptyHomeData,
      categories: [
        { slug: 'ring', name: 'リング' },
        { slug: 'necklace', name: 'ネックレス' },
      ],
    }),
  );

  renderRoute('/');

  const nav = await screen.findByRole('navigation', { name: 'カテゴリー' });
  expect(linkTexts(nav)).toEqual(['新作', 'リング', 'ネックレス']);
  expect(within(nav).getByRole('link', { name: 'リング' })).toHaveAttribute('href', '/categories/ring');
});

test('footer shows the logo, links to the shopping guide and categories, and the contact email', async () => {
  server.use(mockApi.home({ ...emptyHomeData, categories: [{ slug: 'ring', name: 'リング' }] }));

  renderRoute('/');

  const footer = await screen.findByRole('contentinfo');
  expect(within(footer).getByRole('img', { name: 'Y&I Jewelry' })).toBeInTheDocument();
  const guide = within(footer).getByRole('navigation', { name: 'ショッピングガイド' });
  expect(linkTexts(guide)).toEqual([
    '配送・返品について',
    '特定商取引法に基づく表記',
    'プライバシーポリシー',
    '利用規約',
  ]);
  const categories = within(footer).getByRole('navigation', { name: 'カテゴリー（フッター）' });
  expect(linkTexts(categories)).toEqual(['新作', 'リング']);
  expect(within(footer).getByRole('link', { name: 'contact@yijewelry.test' })).toHaveAttribute(
    'href',
    'mailto:contact@yijewelry.test',
  );
});

test('new arrivals section shows an empty state while there are no products', async () => {
  renderRoute('/');

  const newArrivals = await screen.findByRole('region', { name: '新作' });
  expect(within(newArrivals).getByText('ただいま新作を準備中です。')).toBeInTheDocument();
});

test('new arrivals show each product with its price and stock, and link to every product', async () => {
  server.use(
    mockApi.home({
      ...emptyHomeData,
      newArrivals: [
        {
          slug: 'crescent-ring',
          name: '三日月のリング',
          photo: { url: '/images/products/crescent.jpg', alt: '正面から見た三日月のリング' },
          priceYen: 24_000,
          priceVaries: true,
          stockStatus: 'in_stock',
        },
        { slug: 'pearl-earrings', name: 'パールピアス', photo: null, priceYen: 28_000, priceVaries: false, stockStatus: 'sold_out' },
      ],
    }),
  );

  renderRoute('/');

  const newArrivals = await screen.findByRole('region', { name: '新作' });
  const items = within(newArrivals).getAllByRole('listitem');
  expect(items.map((item) => within(item).getByRole('heading').textContent)).toEqual(['三日月のリング', 'パールピアス']);
  expect(within(items[0]!).getByRole('link')).toHaveAttribute('href', '/products/crescent-ring');
  expect(within(items[0]!).getByRole('img', { name: '正面から見た三日月のリング' })).toHaveAttribute(
    'src',
    '/images/products/crescent.jpg',
  );
  expect(within(items[1]!).queryByRole('img')).not.toBeInTheDocument();
  expect(within(items[0]!).getByText('¥24,000〜').parentElement).toHaveTextContent('¥24,000〜（税込）');
  expect(within(items[1]!).getByText('SOLD OUT')).toBeInTheDocument();
  expect(within(newArrivals).getByRole('link', { name: 'すべての新作を見る' })).toHaveAttribute('href', '/products');
});

test('the featured product is picked up with its description, details and a link to its page', async () => {
  server.use(
    mockApi.home({
      ...emptyHomeData,
      featured: {
        slug: 'crescent-ring',
        name: '三日月のリング',
        photo: { url: '/images/products/crescent-worn.jpg', alt: '指につけた三日月のリング' },
        priceYen: 24_000,
        priceVaries: true,
        stockStatus: 'in_stock',
        description: '細い三日月をかたどったリングです。',
        materials: 'K18イエローゴールド',
        variantLabels: ['7号', '9号', '11号'],
      },
    }),
  );

  renderRoute('/');

  const featured = await screen.findByRole('region', { name: '三日月のリング' });
  expect(within(featured).getByText('Pick Up')).toBeInTheDocument();
  expect(within(featured).getByRole('img', { name: '指につけた三日月のリング' })).toHaveAttribute(
    'src',
    '/images/products/crescent-worn.jpg',
  );
  expect(within(featured).getByText('細い三日月をかたどったリングです。')).toBeInTheDocument();
  expect(within(featured).getByText('素材').nextElementSibling).toHaveTextContent('K18イエローゴールド');
  expect(within(featured).getByText('サイズ').nextElementSibling).toHaveTextContent('7号 / 9号 / 11号');
  expect(within(featured).getByRole('link', { name: '詳しく見る' })).toHaveAttribute('href', '/products/crescent-ring');
});

test('without a featured product, nothing is picked up', async () => {
  renderRoute('/');

  await screen.findByRole('region', { name: '新作' });
  expect(screen.queryByText('Pick Up')).not.toBeInTheDocument();
});

test('the categories are offered as links to their pages', async () => {
  server.use(
    mockApi.home({
      ...emptyHomeData,
      categories: [
        { slug: 'rings', name: 'リング' },
        { slug: 'necklaces', name: 'ネックレス' },
        // One the owner added, for which the site has no picture.
        { slug: 'brooches', name: 'ブローチ' },
      ],
    }),
  );

  renderRoute('/');

  const categories = await screen.findByRole('region', { name: 'カテゴリーから探す' });
  expect(within(categories).getAllByRole('link')).toHaveLength(3);
  expect(within(categories).getByRole('link', { name: 'リング' })).toHaveAttribute('href', '/categories/rings');
  expect(within(categories).getByRole('link', { name: 'ネックレス' })).toHaveAttribute('href', '/categories/necklaces');
  expect(within(categories).getByRole('link', { name: 'ブローチ' })).toHaveAttribute('href', '/categories/brooches');
});

test('announces the free shipping threshold above the header', async () => {
  renderRoute('/');

  expect(await screen.findByText('¥20,000以上のご購入で、国内送料無料')).toBeInTheDocument();
});

test('says what shipping costs and how to reach the store, by the store settings', async () => {
  server.use(
    mockApi.store({ shippingFeeYen: 650, freeShippingThresholdYen: 15_000, contactEmail: 'help@yijewelry.test' }),
  );

  renderRoute('/');

  expect(await screen.findByText('国内送料 ¥650。¥15,000以上のご購入で送料無料。')).toBeInTheDocument();
  expect(screen.getByText('サイズやお手入れのご相談は help@yijewelry.test まで。')).toBeInTheDocument();
});

test('says so when shipping is always free', async () => {
  server.use(mockApi.store({ shippingFeeYen: 0, freeShippingThresholdYen: 0, contactEmail: null }));

  renderRoute('/');

  expect(await screen.findByText('国内送料無料')).toBeInTheDocument();
  expect(screen.getByText('国内送料は無料です。')).toBeInTheDocument();
  // Without a contact email, nothing offers one.
  expect(screen.queryByText('Contact')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'お問い合わせ' })).not.toBeInTheDocument();
});

test('when the store settings cannot be read, the page still shows, without amounts or a contact email', async () => {
  server.use(mockApi.store(null));

  renderRoute('/');

  expect(await screen.findByText('日本国内にお届けします。送料はカートでご確認いただけます。')).toBeInTheDocument();
  expect(screen.queryByText(/国内送料無料/)).not.toBeInTheDocument();
  expect(screen.queryByText('Contact')).not.toBeInTheDocument();
});

test('header links to the cart', async () => {
  renderRoute('/');

  const header = await screen.findByRole('banner');
  expect(within(header).getByRole('link', { name: 'カート' })).toHaveAttribute('href', '/cart');
});
