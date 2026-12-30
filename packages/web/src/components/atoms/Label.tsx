import type { ReactNode } from 'react';
import styles from './Label.module.css';

/**
 * An English label (Cormorant Garamond italics), in brand gold on dark
 * grounds or deep gold on light ones. `className` is for the parent's spacing
 * only.
 */
export function Label({
  children,
  ground,
  size = 'medium',
  className,
}: {
  children: ReactNode;
  ground: 'dark' | 'light';
  size?: 'small' | 'medium' | 'large';
  className?: string;
}) {
  return (
    <p lang="en" className={[styles.label, styles[ground], styles[size], className].filter(Boolean).join(' ')}>
      {children}
    </p>
  );
}
