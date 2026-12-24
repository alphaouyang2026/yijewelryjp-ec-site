import type { RouteObject } from 'react-router';
import { AdminErrorPage } from '../components/pages/admin/AdminErrorPage';
import { CartPage } from '../components/pages/cart/CartPage';
import { cartLoader } from '../components/pages/cart/cartLoader';
import { checkoutCancelledLoader } from '../components/pages/checkout/checkoutCancelledLoader';
import { CheckoutCompletePage } from '../components/pages/checkout/CheckoutCompletePage';
import { checkoutCompleteLoader } from '../components/pages/checkout/checkoutCompleteLoader';
import { HomePage } from '../components/pages/home/HomePage';
import { homeLoader } from '../components/pages/home/homeLoader';
import { ProductDetailPage } from '../components/pages/product/ProductDetailPage';
import { productLoader } from '../components/pages/product/productLoader';
import { ProductListPage } from '../components/pages/products/ProductListPage';
import { productListLoader } from '../components/pages/products/productListLoader';
import { OrderPage } from '../components/pages/orders/OrderPage';
import { orderLoader } from '../components/pages/orders/orderLoader';
import { PolicyPage } from '../components/pages/legal/PolicyPage';
import { policyLoader } from '../components/pages/legal/policyLoader';
import { TokushohoPage } from '../components/pages/legal/TokushohoPage';
import { tokushohoLoader } from '../components/pages/legal/tokushohoLoader';
import { NotFoundPage } from '../components/pages/status/NotFoundPage';
import { StoreFramePage } from '../components/pages/store/StoreFramePage';
import { storeFrameLoader } from '../components/pages/store/storeFrameLoader';
import { LOCALES, localizedPath } from '../i18n/locales';
import { paths, POLICIES } from '../paths';
import { BlankHydrateFallback } from './BlankHydrateFallback';
import { LocaleRoot } from './LocaleRoot';
import { StoreRouteError } from './StoreRouteError';

/** A page whose loader fetches its data: blank until the data arrives, the store's error pages if it fails. */
const pageWithData = (route: RouteObject): RouteObject => ({
  HydrateFallback: BlankHydrateFallback,
  ErrorBoundary: StoreRouteError,
  ...route,
});

/**
 * The admin, under /admin in each locale. Its code loads only when an admin
 * page is opened (a separate chunk), so the storefront never downloads it.
 * Its error page is the exception: it must show even when loading that chunk
 * fails.
 */
function adminPages(): RouteObject {
  return {
    path: 'admin',
    HydrateFallback: BlankHydrateFallback,
    ErrorBoundary: AdminErrorPage,
    lazy: async () => {
      const [{ AdminFramePage }, { adminSessionLoader }] = await Promise.all([
        import('../components/pages/admin/AdminFramePage'),
        import('../components/pages/admin/adminSessionLoader'),
      ]);
      return { Component: AdminFramePage, loader: adminSessionLoader };
    },
    children: [
      { index: true, lazy: async () => ({ Component: (await import('../components/pages/admin/AdminHomePage')).AdminHomePage }) },
      {
        path: 'products',
        lazy: async () => {
          const [{ AdminProductListPage }, { adminProductListLoader }] = await Promise.all([
            import('../components/pages/admin/products/AdminProductListPage'),
            import('../components/pages/admin/products/adminProductListLoader'),
          ]);
          return { Component: AdminProductListPage, loader: adminProductListLoader };
        },
      },
      {
        path: 'products/new',
        lazy: async () => {
          const [{ AdminNewProductPage }, { adminNewProductLoader }] = await Promise.all([
            import('../components/pages/admin/products/AdminNewProductPage'),
            import('../components/pages/admin/products/adminProductLoaders'),
          ]);
          return { Component: AdminNewProductPage, loader: adminNewProductLoader };
        },
      },
      {
        path: 'products/:slug/edit',
        lazy: async () => {
          const [{ AdminEditProductPage }, { adminEditProductLoader }] = await Promise.all([
            import('../components/pages/admin/products/AdminEditProductPage'),
            import('../components/pages/admin/products/adminProductLoaders'),
          ]);
          return { Component: AdminEditProductPage, loader: adminEditProductLoader };
        },
      },
      {
        path: 'categories',
        lazy: async () => {
          const [{ AdminCategoriesPage }, { adminCategoriesLoader }] = await Promise.all([
            import('../components/pages/admin/categories/AdminCategoriesPage'),
            import('../components/pages/admin/categories/adminCategoriesLoader'),
          ]);
          return { Component: AdminCategoriesPage, loader: adminCategoriesLoader };
        },
      },
      {
        path: 'orders',
        lazy: async () => {
          const [{ AdminOrderListPage }, { adminOrderListLoader }] = await Promise.all([
            import('../components/pages/admin/orders/AdminOrderListPage'),
            import('../components/pages/admin/orders/adminOrderListLoader'),
          ]);
          return { Component: AdminOrderListPage, loader: adminOrderListLoader };
        },
      },
      {
        path: 'orders/:orderNumber',
        lazy: async () => {
          const [{ AdminOrderPage }, { adminOrderLoader }] = await Promise.all([
            import('../components/pages/admin/orders/AdminOrderPage'),
            import('../components/pages/admin/orders/adminOrderLoader'),
          ]);
          return { Component: AdminOrderPage, loader: adminOrderLoader };
        },
      },
      {
        path: 'settings',
        lazy: async () => {
          const [{ AdminSettingsPage }, { adminSettingsLoader }] = await Promise.all([
            import('../components/pages/admin/settings/AdminSettingsPage'),
            import('../components/pages/admin/settings/adminSettingsLoaders'),
          ]);
          return { Component: AdminSettingsPage, loader: adminSettingsLoader };
        },
      },
      {
        path: 'settings/policies/:policy',
        lazy: async () => {
          const [{ AdminPolicyPage }, { adminPolicyLoader }] = await Promise.all([
            import('../components/pages/admin/settings/AdminPolicyPage'),
            import('../components/pages/admin/settings/adminSettingsLoaders'),
          ]);
          return { Component: AdminPolicyPage, loader: adminPolicyLoader };
        },
      },
    ],
  };
}

/**
 * The page saying that signing in to the admin failed. It is outside the
 * admin's frame, which needs a session: without one, the frame would send the
 * browser to sign in again at once.
 */
function signInFailedPage(): RouteObject {
  return {
    path: 'admin/sign-in-failed',
    HydrateFallback: BlankHydrateFallback,
    ErrorBoundary: AdminErrorPage,
    lazy: async () => ({ Component: (await import('../components/pages/admin/SignInFailedPage')).SignInFailedPage }),
  };
}

/**
 * The store's pages, in the frame that reads the cart and the store settings for them. The
 * frame's loader never fails, so its error page only shows when a page fails
 * to render.
 */
function storeFrame(): RouteObject {
  return pageWithData({
    loader: storeFrameLoader,
    Component: StoreFramePage,
    children: [
      pageWithData({ index: true, loader: homeLoader, Component: HomePage }),
      pageWithData({ path: 'products', loader: productListLoader, Component: ProductListPage }),
      pageWithData({ path: 'categories/:slug', loader: productListLoader, Component: ProductListPage }),
      pageWithData({ path: 'products/:slug', loader: productLoader, Component: ProductDetailPage }),
      pageWithData({ path: 'cart', loader: cartLoader, Component: CartPage }),
      pageWithData({ path: 'checkout/complete', loader: checkoutCompleteLoader, Component: CheckoutCompletePage }),
      // Only cancels the checkout, then sends the browser on to the cart.
      pageWithData({ path: 'checkout/cancelled', loader: checkoutCancelledLoader }),
      pageWithData({ path: 'orders/:orderNumber', loader: orderLoader, Component: OrderPage }),
      pageWithData({ path: 'tokushoho', loader: tokushohoLoader, Component: TokushohoPage }),
      ...POLICIES.map((policy) => pageWithData({ path: policy, loader: policyLoader(policy), Component: PolicyPage })),
      { path: '*', Component: NotFoundPage },
    ],
  });
}

/** The site's pages, relative to a locale's root (the paths match paths.ts): the admin's, and the store's. */
function sitePages(): RouteObject[] {
  return [adminPages(), signInFailedPage(), storeFrame()];
}

/** The same pages under each locale's root: '/' (Japanese), '/zh/' and '/en/'. */
export const routes: RouteObject[] = LOCALES.map((locale) => ({
  path: localizedPath(locale, paths.home),
  Component: LocaleRoot,
  children: sitePages(),
}));
