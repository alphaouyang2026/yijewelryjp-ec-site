import type { PolicyKind } from '@yi/api';
import type { OrderStatus, ProductSort, ProductStatus } from './api';
import { DEFAULT_PRODUCT_SORT } from './productSorts';

declare const pagePathBrand: unique symbol;

/**
 * A page's path without a locale prefix, maybe with a query and hash: '/cart',
 * '/?utm_source=line'. Only `paths` below and `pathWithoutLocale`
 * (i18n/locales.ts) make one, so a path that already has a locale prefix, or
 * any other string, cannot be passed where a page path is expected.
 */
export type PagePath = string & { readonly [pagePathBrand]: true };

const page = (path: string) => path as PagePath;

/**
 * The site's page paths, built only here, without a locale prefix. Route
 * definitions and links both use them; the route table and LocalizedLink add
 * each locale's prefix (i18n/locales.ts).
 */
export const paths = {
  home: page('/'),
  cart: page('/cart'),
  // The payment page sends the customer back to /checkout/complete or
  // /checkout/cancelled (?order=…&token=…), and the emails link to the order
  // page: the API builds those URLs (packages/api
  // ordering/infrastructure/order-page-urls.ts), the same as `order` below.
  /** The order page: the order `number`, which only its checkout `token` shows. */
  order: (number: string, token: string) =>
    page(`/orders/${encodeURIComponent(number)}?${new URLSearchParams({ token })}`),
  products: page('/products'),
  category: (slug: string) => page(`/categories/${slug}`),
  product: (slug: string) => page(`/products/${slug}`),
  /** Every product, or one category's, in `sort` order; the default order (newest) leaves the URL plain. */
  productList: ({ category, sort }: { category?: string; sort: ProductSort }) => {
    const list = category === undefined ? '/products' : `/categories/${category}`;
    return page(sort === DEFAULT_PRODUCT_SORT ? list : `${list}?sort=${sort}`);
  },
  tokushoho: page('/tokushoho'),
  /** A policy page: /privacy, /terms or /shipping-returns. */
  policy: (policy: PolicyKind) => page(`/${policy}`),
  admin: page('/admin'),
  adminSection: (section: AdminSection) => page(`/admin/${section}`),
  /** The admin's product list: every product, or those in `status`. */
  adminProducts: ({ status }: { status?: ProductStatus } = {}) =>
    page(status === undefined ? '/admin/products' : `/admin/products?status=${status}`),
  adminNewProduct: page('/admin/products/new'),
  adminEditProduct: (slug: string) => page(`/admin/products/${slug}/edit`),
  /** The admin's order list: those the owner has something to do for, or those in `status`. */
  adminOrders: ({ status }: { status?: OrderStatus } = {}) =>
    page(status === undefined ? '/admin/orders' : `/admin/orders?status=${status}`),
  adminOrder: (orderNumber: string) => page(`/admin/orders/${orderNumber}`),
  adminPolicy: (policy: PolicyKind) => page(`/admin/settings/policies/${policy}`),
};

/** Every policy page: a Record, so type checking fails if it leaves out one the API has. */
const POLICY_PAGES: Record<PolicyKind, true> = { 'shipping-returns': true, privacy: true, terms: true };

/** The policy pages, in the admin's order. */
export const POLICIES = Object.keys(POLICY_PAGES) as PolicyKind[];

/** The admin's sections, in its navigation's order. */
export const ADMIN_SECTIONS = ['products', 'categories', 'orders', 'settings'] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];
