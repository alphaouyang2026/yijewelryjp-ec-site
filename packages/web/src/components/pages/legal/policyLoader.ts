import type { PolicyKind } from '@yi/api';
import type { LoaderFunctionArgs } from 'react-router';
import { api } from '../../../api';
import { localeOfPath } from '../../../i18n/locales';
import { fetchCategories } from './fetchCategories';

/** The loader of the policy page `policy`: its text in the page's locale (or in Japanese), and the navigation's categories. */
export const policyLoader =
  (policy: PolicyKind) =>
  async ({ url }: LoaderFunctionArgs) => {
    const locale = localeOfPath(url.pathname);
    const [res, categories] = await Promise.all([
      api.policies[':policy'].$get({ param: { policy }, query: { locale } }),
      fetchCategories(locale),
    ]);
    if (!res.ok) throw new Error(`Policy page request failed with status ${res.status}`);
    return { policy, page: await res.json(), categories };
  };
