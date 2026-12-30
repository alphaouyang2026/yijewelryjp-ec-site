import type { Category } from '../../api';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { categoryPicture } from '../../pictures';
import { Label } from '../atoms/Label';
import { LocalizedLink } from '../atoms/LocalizedLink';
import { Picture } from '../atoms/Picture';
import styles from './CategoryGrid.module.css';

/** The categories side by side, light and dark pictures in turn, each linking to its product list. */
export function CategoryGrid({ categories }: { categories: Category[] }) {
  const text = useMessages().home;

  return (
    <section aria-label={text.categoriesTitle}>
      <ul className={styles.grid}>
        {categories.map((category) => {
          const picture = categoryPicture(category.slug);
          const ground = picture?.ground ?? 'light';
          return (
            <li key={category.slug} className={styles.compartment}>
              <LocalizedLink to={paths.category(category.slug)} className={[styles.link, styles[ground]].join(' ')}>
                {picture && <Picture src={picture.src} />}
                <div className={styles.text}>
                  {picture?.label === category.name ? (
                    <Label ground={ground} size="large">
                      {category.name}
                    </Label>
                  ) : (
                    <>
                      {/* Decorative: the name below says the same. */}
                      {picture && (
                        <div aria-hidden="true">
                          <Label ground={ground} size="large">
                            {picture.label}
                          </Label>
                        </div>
                      )}
                      <span className={styles.name}>{category.name}</span>
                    </>
                  )}
                </div>
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
