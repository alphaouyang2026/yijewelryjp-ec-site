import type { ReactNode } from 'react';
import type { Category, StoreInfo } from '../../api';
import { AnnouncementBar } from '../organisms/AnnouncementBar';
import { SiteFooter } from '../organisms/SiteFooter';
import { SiteHeader } from '../organisms/SiteHeader';

/**
 * The storefront's page frame: announcement bar, header, the page's content,
 * footer. `cartQuantity` is how many the cart holds, and `store` the
 * shipping rates and contact email (each null when not known).
 */
export function StoreLayout({
  categories,
  cartQuantity,
  store,
  children,
}: {
  categories: Category[];
  cartQuantity: number | null;
  store: StoreInfo | null;
  children: ReactNode;
}) {
  return (
    <>
      {store && <AnnouncementBar freeShippingThresholdYen={store.freeShippingThresholdYen} />}
      <SiteHeader categories={categories} cartQuantity={cartQuantity} />
      <main>{children}</main>
      <SiteFooter categories={categories} contactEmail={store?.contactEmail ?? null} />
    </>
  );
}
