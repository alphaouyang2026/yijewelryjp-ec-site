import styles from './Price.module.css';

/**
 * A tax-inclusive price: `amount` as the site writes it (¥24,000, maybe marked
 * as a starting price) followed by the locale's tax note. `size` is the card
 * or product-page size of spec #1.
 */
export function Price({
  amount,
  taxNote,
  size = 'card',
}: {
  amount: string;
  taxNote: string;
  size?: 'card' | 'detail';
}) {
  return (
    <p className={[styles.price, styles[size]].join(' ')}>
      <span className={styles.amount}>{amount}</span>
      <span className={styles.taxNote}>{taxNote}</span>
    </p>
  );
}
