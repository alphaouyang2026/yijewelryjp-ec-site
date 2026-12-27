import type { PolicyKind } from '../../store/application/get-policy-page';
import type { Locale } from '../../shared-kernel/locale';

export const BRAND_NAME = 'Y&I Jewelry';

/** What search results and link previews say of the pages, in one locale. */
type PageTexts = {
  home: { description: string };
  products: { title: string; description: string };
  category: { description: (name: string) => string };
  /** A product's tax-inclusive price, which its description starts with; `varies`: the lowest of several. */
  price: (amount: string, varies: boolean) => string;
  tokushoho: string;
  policies: Record<PolicyKind, string>;
  notFound: string;
};

/**
 * The titles are those the frontend gives the same pages (packages/web/src/i18n/messages),
 * which it shows once it runs; the end-to-end tests check that the two agree.
 */
export const PAGE_TEXTS: Record<Locale, PageTexts> = {
  ja: {
    home: { description: 'Y&I Jewelry の公式オンラインストアです。新作ジュエリーをご覧いただけます。日本国内にお届けします。' },
    products: { title: 'すべての商品', description: 'Y&I Jewelry のすべての商品をご覧いただけます。価格はすべて税込です。' },
    category: { description: (name) => `Y&I Jewelry の${name}の一覧です。価格はすべて税込です。` },
    price: (amount, varies) => `${amount}${varies ? '〜' : ''}（税込）`,
    tokushoho: '特定商取引法に基づく表記',
    policies: { 'shipping-returns': '配送・返品について', privacy: 'プライバシーポリシー', terms: '利用規約' },
    notFound: 'ページが見つかりません',
  },
  zh: {
    home: { description: 'Y&I Jewelry 官方网店。欢迎选购新品珠宝，配送至日本国内。' },
    products: { title: '全部商品', description: '浏览 Y&I Jewelry 的全部商品。所示价格均为含税价格。' },
    category: { description: (name) => `浏览 Y&I Jewelry 的${name}。所示价格均为含税价格。` },
    price: (amount, varies) => `${amount}${varies ? '起' : ''}（含税）`,
    tokushoho: '基于《特定商业交易法》的标示',
    policies: { 'shipping-returns': '配送与退换货', privacy: '隐私政策', terms: '使用条款' },
    notFound: '页面不存在',
  },
  en: {
    home: { description: 'The official Y&I Jewelry online store. Browse our new arrivals. We ship within Japan.' },
    products: { title: 'All products', description: 'Browse everything from Y&I Jewelry. All prices include tax.' },
    category: { description: (name) => `Browse ${name} from Y&I Jewelry. All prices include tax.` },
    price: (amount, varies) => `${varies ? 'From ' : ''}${amount} (tax incl.)`,
    tokushoho: 'Notice under the Act on Specified Commercial Transactions',
    policies: { 'shipping-returns': 'Shipping & Returns', privacy: 'Privacy Policy', terms: 'Terms of Use' },
    notFound: 'Page not found',
  },
};
