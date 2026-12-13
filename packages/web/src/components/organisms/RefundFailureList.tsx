import { useId } from 'react';
import type { AdminOrder } from '../../api';
import { formatDateTime, formatYen } from '../../i18n/format';
import { useLocale } from '../../i18n/useLocale';
import { useMessages } from '../../i18n/useMessages';
import { Button } from '../atoms/Button';
import styles from './RefundFailureList.module.css';

/**
 * An order's failed refunds: each one's amount and why, and when it was
 * recorded or resolved. While some are not resolved, what the owner is to do:
 * refund the customer another way, then mark them resolved (`onResolve`). But
 * while the order is being cancelled (`cancelling`): deal with the cause and
 * continue the cancellation, which refunds again and resolves them; refunding
 * another way as well would refund the customer twice.
 */
export function RefundFailureList({
  failures,
  cancelling,
  busy,
  onResolve,
}: {
  failures: AdminOrder['refundFailures'];
  cancelling: boolean;
  busy: boolean;
  onResolve: () => void;
}) {
  const text = useMessages().admin.order;
  const locale = useLocale();
  const headingId = useId();
  const unresolved = failures.some((failure) => failure.resolvedAt === null);

  return (
    <section className={unresolved ? styles.unresolved : styles.resolved} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        {text.refundFailuresTitle}
      </h2>
      {unresolved && <p>{cancelling ? text.refundFailuresCancellingIntro : text.refundFailuresIntro}</p>}
      <ul className={styles.list}>
        {failures.map((failure) => (
          <li key={failure.refundId}>
            <span>{text.refundFailure(formatYen(failure.amountYen), text.refundFailureReasons[failure.reason])}</span>
            <span className={styles.when}>
              {failure.resolvedAt
                ? text.refundFailureResolved(formatDateTime(failure.resolvedAt, locale))
                : text.refundFailureRecorded(formatDateTime(failure.recordedAt, locale))}
            </span>
          </li>
        ))}
      </ul>
      {unresolved && !cancelling && (
        <Button variant="secondary" disabled={busy} onClick={onResolve} className={styles.resolve}>
          {text.resolveRefundFailures}
        </Button>
      )}
    </section>
  );
}
