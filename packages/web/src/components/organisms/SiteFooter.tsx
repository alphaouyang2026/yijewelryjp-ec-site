import type { PolicyKind } from '@yi/api';
import type { Category } from '../../api';
import { BRAND_NAME } from '../../brand';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { EmailLink } from '../atoms/EmailLink';
import { Label } from '../atoms/Label';
import { Logo } from '../atoms/Logo';
import { NavLinkList } from '../molecules/NavLinkList';
import styles from './SiteFooter.module.css';
import { useCategoryLinks } from './useCategoryLinks';

/**
 * The store's footer: the shopping guide (policy pages and the tokushoho
 * notice), the categories, and the contact email, if the store has one.
 */
export function SiteFooter({ categories, contactEmail }: { categories: Category[]; contactEmail: string | null }) {
  const messages = useMessages();
  const text = messages.footer;
  const categoryLinks = useCategoryLinks(categories);
  const policyLink = (policy: PolicyKind) => ({ to: paths.policy(policy), text: messages.policyPage.titles[policy] });
  const guideLinks = [
    policyLink('shipping-returns'),
    { to: paths.tokushoho, text: messages.tokushohoPage.title },
    policyLink('privacy'),
    policyLink('terms'),
  ];

  return (
    <footer className={styles.footer}>
      <div className={styles.columns}>
        <div className={styles.brand}>
          <Logo alt={BRAND_NAME} size="footer" />
          <p className={styles.tagline}>{text.tagline}</p>
        </div>
        <nav aria-label={text.guideNav} className={styles.column}>
          <Label ground="dark" className={styles.columnTitle}>
            {text.guideLabel}
          </Label>
          <NavLinkList links={guideLinks} variant="footer" />
        </nav>
        <nav aria-label={text.categoriesNav} className={styles.column}>
          <Label ground="dark" className={styles.columnTitle}>
            {text.categoriesLabel}
          </Label>
          <NavLinkList links={categoryLinks} variant="footer" />
        </nav>
        {contactEmail && (
          <div className={styles.column}>
            <Label ground="dark" className={styles.columnTitle}>
              {text.contactLabel}
            </Label>
            <EmailLink email={contactEmail} variant="caption" />
          </div>
        )}
      </div>
      <div className={styles.bottomWrap}>
        <div className={styles.bottom}>
          <span>{text.copyrightSign} {BRAND_NAME}</span>
          <span>{text.pricesIncludeTax}</span>
        </div>
      </div>
    </footer>
  );
}
