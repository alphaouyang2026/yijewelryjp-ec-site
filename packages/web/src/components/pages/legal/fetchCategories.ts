import { api } from '../../../api';
import type { Locale } from '../../../i18n/locales';

/** The categories, for the navigation of a page whose own data has none. */
export async function fetchCategories(locale: Locale) {
  const res = await api.home.$get({ query: { locale } });
  if (!res.ok) throw new Error(`Home data request failed with status ${res.status}`);
  return (await res.json()).categories;
}
