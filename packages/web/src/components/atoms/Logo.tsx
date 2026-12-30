import { LOGO_FILE_SIZE, LOGO_URLS } from '../../brand';
import styles from './Logo.module.css';

/** The logo's colors in each place: the header is light, the footer dark. */
const GROUND = { header: 'light', footer: 'dark' } as const;

/** The logo as the header or the footer shows it. */
export function Logo({ alt, size }: { alt: string; size: 'header' | 'footer' }) {
  return (
    <img
      src={LOGO_URLS[GROUND[size]]}
      alt={alt}
      width={LOGO_FILE_SIZE.width}
      height={LOGO_FILE_SIZE.height}
      className={styles[size]}
    />
  );
}
