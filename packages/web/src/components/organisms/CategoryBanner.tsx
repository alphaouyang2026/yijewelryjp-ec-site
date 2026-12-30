import type { Category } from '../../api';
import { useMessages } from '../../i18n/useMessages';
import { allItemsPicture, categoryPicture } from '../../pictures';
import { Breadcrumb } from '../molecules/Breadcrumb';
import { PictureBanner } from '../molecules/PictureBanner';
import { SectionHeading } from '../molecules/SectionHeading';
import styles from './CategoryBanner.module.css';

/**
 * The top of a product list: which category it shows (every product when
 * null), with a sentence about it, over its wide picture. A category the
 * owner added has neither sentence nor picture: its name on the plain ground.
 */
export function CategoryBanner({ category }: { category: Category | null }) {
  const text = useMessages().productList;
  const picture = category ? categoryPicture(category.slug) : allItemsPicture;
  const title = category?.name ?? text.allTitle;
  const intros: Partial<Record<string, string>> = text.categoryIntros;
  const intro = category ? intros[category.slug] : text.allIntro;

  const ground = picture?.ground ?? 'light';

  return (
    <PictureBanner picture={picture?.banner} ground={ground} eager>
      <Breadcrumb current={title} ground={ground} />
      <SectionHeading level={1} ground={ground} label={picture?.label ?? text.categoryLabel} title={title} />
      {intro && <p className={styles.intro}>{intro}</p>}
    </PictureBanner>
  );
}
