import type { GetProduct, ProductDetail } from '../../catalog/application/get-product';
import type { ListProducts } from '../../catalog/application/list-products';
import type { Locale } from '../../shared-kernel/locale';
import { formatYen, yen } from '../../shared-kernel/money';
import { POLICY_KINDS } from '../../store/application/get-policy-page';
import { BRAND_NAME, PAGE_TEXTS } from './page-texts';
import { categoryPath, pageOfPath, productPath } from './site-paths';

export type { ProductDetail };

/** What a page's HTML says about it to search engines and link previews. */
export type PageDescription = {
  locale: Locale;
  title: string;
} & (
  | {
      kind: 'public';
      /** The page's one path, without the locale's prefix: its canonical URL and those in other locales. */
      path: string;
      description: string | null;
      /** On a product's page. */
      product: ProductDetail | null;
    }
  /** For the visitor alone (the cart, checkout, orders, the admin): not for search engines. */
  | { kind: 'private' }
  /** No such page, or a product customers cannot see. */
  | { kind: 'not_found' }
);

export type DescribePage = (urlPath: string) => Promise<PageDescription>;

/** The pages for the visitor alone, as the frontend's route table has them (packages/web/src/app/routes.ts). */
const PRIVATE_PAGES = /^\/(cart|checkout\/(complete|cancelled)|orders\/[^/]+|admin(\/.*)?)$/;

/** Longer descriptions are cut: search results and previews show about this much. */
const MAX_DESCRIPTION_LENGTH = 120;

/** Query: what the page at a URL's path is, in the locale the path is in. */
export function describePage(deps: { getProduct: GetProduct; listProducts: ListProducts }): DescribePage {
  return async (urlPath) => {
    const { locale, path } = pageOfPath(urlPath);
    const texts = PAGE_TEXTS[locale];
    const publicPage = (title: string | null, description: string | null, product: ProductDetail | null = null) =>
      ({ kind: 'public', locale, path, title: pageTitle(title), description, product }) as const;
    const notFound = { kind: 'not_found', locale, title: pageTitle(texts.notFound) } as const;

    if (path === '/') return publicPage(null, texts.home.description);
    if (path === '/products') return publicPage(texts.products.title, texts.products.description);
    if (path === '/tokushoho') return publicPage(texts.tokushoho, null);
    const policy = POLICY_KINDS.find((kind) => path === `/${kind}`);
    if (policy) return publicPage(texts.policies[policy], null);
    if (PRIVATE_PAGES.test(path)) return { kind: 'private', locale, title: BRAND_NAME };

    const productSlug = slugIn(path, '/products/');
    if (productSlug !== undefined) {
      const page = await deps.getProduct({ locale, slug: productSlug });
      if (!page) return notFound;
      const { product } = page;
      return { ...publicPage(product.name, productDescription(product, locale), product), path: productPath(product.slug) };
    }

    const categorySlug = slugIn(path, '/categories/');
    if (categorySlug !== undefined) {
      const category = (await deps.listProducts({ locale, sort: 'newest', categorySlug }))?.category;
      if (!category) return notFound;
      return { ...publicPage(category.name, texts.category.description(category.name)), path: categoryPath(category.slug) };
    }

    return notFound;
  };
}

function pageTitle(title: string | null): string {
  return title === null ? BRAND_NAME : `${title} | ${BRAND_NAME}`;
}

/** The slug in a path of `parent` and one more segment. A segment that is not valid percent-encoding is no slug. */
function slugIn(path: string, parent: string): string | undefined {
  const segment = path.startsWith(parent) ? path.slice(parent.length) : '';
  if (segment === '' || segment.includes('/')) return undefined;
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/** The price first, so link previews show it, then as much of the owner's description as fits. */
function productDescription(product: ProductDetail, locale: Locale): string {
  const prices = product.variants.map((variant) => variant.priceYen);
  const lowest = Math.min(...prices);
  const price = PAGE_TEXTS[locale].price(formatYen(yen(lowest)), prices.some((other) => other !== lowest));
  const text = [...`${price} ${product.description}`.replaceAll(/\s+/g, ' ').trim()];
  return text.length <= MAX_DESCRIPTION_LENGTH ? text.join('') : `${text.slice(0, MAX_DESCRIPTION_LENGTH - 1).join('')}…`;
}
