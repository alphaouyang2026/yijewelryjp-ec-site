import type { LoaderFunctionArgs } from 'react-router';
import { api } from '../../../api';
import { localeOfPath } from '../../../i18n/locales';
import { fetchCategories } from './fetchCategories';

/** The tokushoho notice, and the navigation's categories. */
export async function tokushohoLoader({ url }: LoaderFunctionArgs) {
  const [res, categories] = await Promise.all([
    api.tokushoho.$get(),
    fetchCategories(localeOfPath(url.pathname)),
  ]);
  if (!res.ok) throw new Error(`Tokushoho notice request failed with status ${res.status}`);
  return { items: (await res.json()).items, categories };
}
