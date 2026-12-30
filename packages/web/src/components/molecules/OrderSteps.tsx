import { useMessages } from '../../i18n/useMessages';
import styles from './OrderSteps.module.css';

/**
 * How far a paid order has come, as a line of steps: ordered, paid, shipped.
 * Decorative, so hidden from assistive technology: the page also states the
 * order's status in words.
 */
export function OrderSteps({ status }: { status: 'paid' | 'shipped' }) {
  const text = useMessages();
  const steps = [text.orderPage.placed, text.checkout.statuses.paid, text.checkout.statuses.shipped];
  const current = status === 'paid' ? 1 : 2;

  return (
    <ol aria-hidden="true" className={styles.steps}>
      {steps.map((step, index) => (
        <li
          key={step}
          className={[styles.step, index < current ? styles.done : index === current ? styles.current : styles.ahead].join(' ')}
        >
          {step}
        </li>
      ))}
    </ol>
  );
}
