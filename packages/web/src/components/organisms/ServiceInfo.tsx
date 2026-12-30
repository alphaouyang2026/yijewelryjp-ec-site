import type { StoreInfo } from '../../api';
import { useMessages } from '../../i18n/useMessages';
import { InfoList, type InfoItem } from '../molecules/InfoList';
import { shippingText } from './shippingText';
import styles from './ServiceInfo.module.css';

/**
 * Shipping, payment and contact, side by side.
 * Contact is left out while the store has no contact email (or it is not known).
 */
export function ServiceInfo({ store }: { store: StoreInfo | null }) {
  const text = useMessages().home;
  const items: InfoItem[] = [
    { icon: 'truck', title: text.shippingTitle, body: shippingText(text, store) },
    { icon: 'lock', title: text.paymentTitle, body: text.paymentText },
    ...(store?.contactEmail
      ? [{ icon: 'mail' as const, title: text.contactTitle, body: text.contactText(store.contactEmail) }]
      : []),
  ];

  return (
    <div className={styles.band}>
      <InfoList items={items} />
    </div>
  );
}
