import type { ReactNode } from 'react';
import { Icon } from '../atoms/Icon';
import styles from './Disclosure.module.css';

/** A titled part of a page that can be folded away; open at first. */
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details open className={styles.disclosure}>
      <summary className={styles.title}>
        {title}
        <span className={styles.icon}>
          <Icon name="chevron" />
        </span>
      </summary>
      <div className={styles.content}>{children}</div>
    </details>
  );
}
