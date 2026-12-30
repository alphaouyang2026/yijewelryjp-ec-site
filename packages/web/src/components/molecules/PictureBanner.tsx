import type { ReactNode } from 'react';
import { Picture } from '../atoms/Picture';
import styles from './PictureBanner.module.css';

/**
 * A wide picture across the page (one of pictures.ts's banners, with the piece
 * on its right) and text over its empty left side; on phones the text goes
 * below the picture. `ground` is the picture's, and so the text's. Without a
 * picture, the text on its ground alone. `size` is `tall` for the home page.
 */
export function PictureBanner({
  picture,
  ground,
  size = 'banner',
  eager = false,
  children,
}: {
  picture?: string;
  ground: 'dark' | 'light';
  size?: 'tall' | 'banner';
  eager?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={[styles.banner, styles[ground], styles[size], picture ? '' : styles.plain].filter(Boolean).join(' ')}>
      {picture && (
        <div className={styles.picture}>
          <Picture src={picture} eager={eager} />
        </div>
      )}
      <div className={styles.inner}>{children}</div>
    </div>
  );
}
