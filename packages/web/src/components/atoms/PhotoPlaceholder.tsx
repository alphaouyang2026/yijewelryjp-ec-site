import styles from './PhotoPlaceholder.module.css';

/**
 * Where a photo goes when a product has none: a plain ground in the photo's
 * shape. Decorative, so hidden from assistive technology; the
 * product's name says what it is.
 */
export function PhotoPlaceholder({
  shape,
}: {
  shape: 'product' | 'square' | 'fill';
}) {
  return <div aria-hidden="true" className={[styles.placeholder, styles[shape]].join(' ')} />;
}
