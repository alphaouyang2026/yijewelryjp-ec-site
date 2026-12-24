import styles from './EmailLink.module.css';

/** A link that writes to `email`, which is also its text: `caption` for small text on dark grounds, `text` within text. */
export function EmailLink({ email, variant }: { email: string; variant: 'caption' | 'text' }) {
  return (
    <a href={`mailto:${email}`} className={styles[variant]}>
      {email}
    </a>
  );
}
