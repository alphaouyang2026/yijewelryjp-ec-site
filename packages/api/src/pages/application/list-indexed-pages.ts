import type { ListProducts } from '../../catalog/application/list-products';
import { POLICY_KINDS, type GetPolicyPage } from '../../store/application/get-policy-page';
import { categoryPath, productPath } from './site-paths';

/** The paths, without a locale's prefix, of the pages the sitemap lists. */
export type ListIndexedPages = () => Promise<string[]>;

/** Query: the home page, every category, every listed product, and the policy pages the owner has written. */
export function listIndexedPages(deps: { listProducts: ListProducts; getPolicyPage: GetPolicyPage }): ListIndexedPages {
  return async () => {
    const [catalog, policies] = await Promise.all([
      deps.listProducts({ locale: 'ja', sort: 'newest' }),
      Promise.all(
        POLICY_KINDS.map(async (kind) => ({ kind, page: await deps.getPolicyPage({ kind, locale: 'ja' }) })),
      ),
    ]);
    return [
      '/',
      ...(catalog?.categories ?? []).map(({ slug }) => categoryPath(slug)),
      ...(catalog?.products ?? []).map(({ slug }) => productPath(slug)),
      ...policies.filter(({ page }) => page.html !== null).map(({ kind }) => `/${kind}`),
    ];
  };
}
