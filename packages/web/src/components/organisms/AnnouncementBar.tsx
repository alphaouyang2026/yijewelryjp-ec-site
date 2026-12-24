import { formatYen } from '../../i18n/format';
import { useMessages } from '../../i18n/useMessages';
import styles from './AnnouncementBar.module.css';

/** Above the header: the subtotal from which shipping is free, or that it always is (a threshold of 0). */
export function AnnouncementBar({ freeShippingThresholdYen }: { freeShippingThresholdYen: number }) {
  const text = useMessages().announcement;
  return (
    <p className={styles.bar}>
      {freeShippingThresholdYen === 0 ? text.alwaysFreeShipping : text.freeShipping(formatYen(freeShippingThresholdYen))}
    </p>
  );
}
