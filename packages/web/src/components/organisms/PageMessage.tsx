import { paths } from '../../paths';
import { allItemsPicture } from '../../pictures';
import { LocalizedLink } from '../atoms/LocalizedLink';
import { PictureBanner } from '../molecules/PictureBanner';
import styles from './PageMessage.module.css';

/** A page that only has something to say, such as "page not found": its title, a line of text, and a link home, over a picture. */
export function PageMessage({ title, text, homeLink }: { title: string; text: string; homeLink: string }) {
  return (
    <PictureBanner picture={allItemsPicture.banner} ground={allItemsPicture.ground} size="tall" eager>
      <h1 className={styles.title}>{title}</h1>
      <p>{text}</p>
      <LocalizedLink to={paths.home} variant="buttonPrimary">
        {homeLink}
      </LocalizedLink>
    </PictureBanner>
  );
}
