import type { ProductPhoto } from '../../api';
import { useMessages } from '../../i18n/useMessages';
import { Photo } from '../atoms/Photo';
import { PhotoPlaceholder } from '../atoms/PhotoPlaceholder';
import styles from './PhotoGallery.module.css';

/**
 * A product's photos on its page, in the owner's order: on desktop the first
 * one large and the rest below it, two across; on phones a strip to swipe
 * through. Without photos, the photo's place.
 */
export function PhotoGallery({ photos }: { photos: ProductPhoto[] }) {
  const text = useMessages().productPage;

  if (photos.length === 0) return <PhotoPlaceholder shape="square" />;
  return (
    // Focusable, so that the keyboard can scroll the strip too.
    <ul aria-label={text.photos} tabIndex={0} className={styles.photos}>
      {photos.map((photo, index) => (
        <li key={photo.url} className={styles.photo}>
          <Photo src={photo.url} alt={photo.alt} shape="square" eager={index === 0} />
        </li>
      ))}
    </ul>
  );
}
