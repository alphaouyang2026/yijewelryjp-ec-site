import type { Category } from '../../api';
import { BRAND_NAME } from '../../brand';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { Icon } from '../atoms/Icon';
import { LocalizedLink } from '../atoms/LocalizedLink';
import { Logo } from '../atoms/Logo';
import { LocaleSwitcher } from '../molecules/LocaleSwitcher';
import { NavLinkList } from '../molecules/NavLinkList';
import styles from './SiteHeader.module.css';
import { useCategoryLinks } from './useCategoryLinks';

/**
 * The store's header: the category navigation, the logo in the middle, the
 * locale switcher and the cart (with how many it holds, once there are any;
 * `cartQuantity` is null when that is not known).
 */
export function SiteHeader({ categories, cartQuantity }: { categories: Category[]; cartQuantity: number | null }) {
  const text = useMessages().header;
  const categoryLinks = useCategoryLinks(categories);
  const count = cartQuantity ?? 0;

  return (
    <header className={styles.header}>
      <nav aria-label={text.categoriesNav} className={styles.nav}>
        <NavLinkList links={categoryLinks} variant="header" />
      </nav>
      <LocalizedLink to={paths.home} className={styles.logoLink}>
        <Logo alt={BRAND_NAME} size="header" />
      </LocalizedLink>
      <div className={styles.tools}>
        <LocaleSwitcher className={styles.localeSwitcher} />
        <LocalizedLink
          to={paths.cart}
          aria-label={count > 0 ? text.cartWithCount(count) : text.cart}
          variant="icon"
          className={styles.cart}
        >
          <Icon name="bag" />
          {count > 0 && (
            <span aria-hidden="true" className={styles.cartCount}>
              {count}
            </span>
          )}
        </LocalizedLink>
      </div>
    </header>
  );
}
