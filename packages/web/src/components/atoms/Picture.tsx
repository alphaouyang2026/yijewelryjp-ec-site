import styles from './Picture.module.css';

/** No alternative text: assistive technology passes over the picture. */
const DECORATIVE = '';

/**
 * One of the storefront's own pictures (pictures.ts), filling its parent,
 * which is positioned and sets its size. Decorative: the text over or beside
 * it says what matters, so it has no alternative text. Pictures further down a page load as they come
 * into view, unless `eager`.
 */
export function Picture({ src, eager = false }: { src: string; eager?: boolean }) {
  return (
    <img
      src={src}
      alt={DECORATIVE}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      decoding="async"
      className={styles.picture}
    />
  );
}
