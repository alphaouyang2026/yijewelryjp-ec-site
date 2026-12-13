import { useId, useState } from 'react';
import { formatYen } from '../../i18n/format';
import { useMessages } from '../../i18n/useMessages';
import { Button } from '../atoms/Button';
import styles from './CancelOrderPanel.module.css';

/**
 * Where the owner cancels a paid order, refunding its `totalYen` in full: it
 * asks once more before it calls `onCancel`, as a cancellation cannot be undone.
 */
export function CancelOrderPanel({ totalYen, busy, onCancel }: { totalYen: number; busy: boolean; onCancel: () => void }) {
  const text = useMessages().admin.order;
  const headingId = useId();
  const [confirming, setConfirming] = useState(false);

  function cancel() {
    setConfirming(false);
    onCancel();
  }

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        {text.cancelTitle}
      </h2>
      <p>{text.cancelIntro(formatYen(totalYen))}</p>
      {confirming ? (
        <>
          <p className={styles.confirm}>{text.confirmCancel}</p>
          <div className={styles.actions}>
            <Button variant="primary" disabled={busy} onClick={cancel}>
              {text.cancel}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
              {text.keep}
            </Button>
          </div>
        </>
      ) : (
        <Button variant="secondary" disabled={busy} onClick={() => setConfirming(true)} className={styles.start}>
          {text.startCancel}
        </Button>
      )}
    </section>
  );
}
