import type { StoreInfo } from '../../api';
import { formatYen } from '../../i18n/format';
import type { Messages } from '../../i18n/messages/ja';
import { useMessages } from '../../i18n/useMessages';
import { Icon, type IconName } from '../atoms/Icon';
import styles from './ServiceInfo.module.css';

/** What shipping costs, by the store settings; without an amount when they are not known. */
function shippingText(text: Messages['home'], store: StoreInfo | null): string {
  if (!store) return text.shippingUnknown;
  if (store.freeShippingThresholdYen === 0) return text.shippingAlwaysFree;
  return text.shippingText(formatYen(store.shippingFeeYen), formatYen(store.freeShippingThresholdYen));
}

/**
 * Shipping, payment and contact, side by side on a mist band (home mock).
 * Contact is left out while the store has no contact email (or it is not known).
 */
export function ServiceInfo({ store }: { store: StoreInfo | null }) {
  const text = useMessages().home;
  const items: { icon: IconName; title: string; body: string }[] = [
    { icon: 'truck', title: text.shippingTitle, body: shippingText(text, store) },
    { icon: 'lock', title: text.paymentTitle, body: text.paymentText },
    ...(store?.contactEmail
      ? [{ icon: 'mail' as const, title: text.contactTitle, body: text.contactText(store.contactEmail) }]
      : []),
  ];

  return (
    <div className={styles.band}>
      <ul className={styles.items}>
        {items.map((item) => (
          <li key={item.icon} className={styles.item}>
            <span className={styles.icon}>
              <Icon name={item.icon} />
            </span>
            <div>
              <h2 className={styles.title}>{item.title}</h2>
              <p className={styles.body}>{item.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
