import { Hono } from 'hono';
import { createApp, type AppDeps } from './app';
import { getProduct } from './catalog/application/get-product';
import { listProducts } from './catalog/application/list-products';
import { describePage } from './pages/application/describe-page';
import { listIndexedPages } from './pages/application/list-indexed-pages';
import { pageRoutes, type Site } from './pages/interface/page-routes';
import { getPolicyPage } from './store/application/get-policy-page';

export type SiteDeps = AppDeps & {
  site: Site;
  /** packages/web's index.html, as built: every page's HTML is made from it. */
  shellHtml: string;
};

/**
 * Everything of the site but its files: the API under /api, and at every
 * other path a page's HTML. (Locally, Vite serves the pages: local.ts runs the API alone.)
 */
export function createSite(deps: SiteDeps) {
  const catalog = { getProduct: getProduct(deps), listProducts: listProducts(deps) };
  return new Hono()
    .route('/', createApp(deps))
    .all('/api/*', (c) => c.notFound())
    .route(
      '/',
      pageRoutes({
        ...deps,
        describePage: describePage(catalog),
        listIndexedPages: listIndexedPages({ ...catalog, getPolicyPage: getPolicyPage(deps) }),
      }),
    );
}
