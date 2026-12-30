import { useMessages } from '../../i18n/useMessages';
import type { PagePath } from '../../paths';
import { LocalizedLink } from '../atoms/LocalizedLink';
import styles from './LegalNav.module.css';
import { useGuideLinks } from './useGuideLinks';

/** Links between the shopping guide's pages, beside their text; the page shown (`current`) is marked. */
export function LegalNav({ current }: { current: PagePath }) {
  const text = useMessages();
  const links = useGuideLinks();
  return (
    <nav aria-label={text.legalNav} className={styles.nav}>
      {links.map((link) => (
        <LocalizedLink
          key={link.to}
          to={link.to}
          variant="option"
          aria-current={link.to === current ? 'page' : undefined}
        >
          {link.text}
        </LocalizedLink>
      ))}
    </nav>
  );
}
