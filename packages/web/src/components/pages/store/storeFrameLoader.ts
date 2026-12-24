import type { LoaderFunctionArgs } from 'react-router';
import { api, type StoreInfo } from '../../../api';
import { localeOfPath, type Locale } from '../../../i18n/locales';
import type { StoreFrame } from './storeFrame';

/**
 * What every store page's frame needs: how many the cart holds, for the
 * header, and the store's shipping rates and contact email, for the
 * announcement bar and the footer. Either is null when it could not be read:
 * the store can still be browsed, without the count or without the amounts.
 */
export async function storeFrameLoader({ url }: LoaderFunctionArgs): Promise<StoreFrame> {
  const [cartQuantity, store] = await Promise.all([readCartQuantity(localeOfPath(url.pathname)), readStoreInfo()]);
  return { cartQuantity, store };
}

async function readCartQuantity(locale: Locale): Promise<number | null> {
  try {
    const res = await api.cart.$get({ query: { locale } });
    return res.ok ? (await res.json()).quantity : null;
  } catch {
    return null;
  }
}

async function readStoreInfo(): Promise<StoreInfo | null> {
  try {
    const res = await api.store.$get();
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
