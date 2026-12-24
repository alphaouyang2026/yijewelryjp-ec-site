import type { PolicyKind } from '@yi/api';
import type { PolicyPage } from '../../api';
import { htmlLang } from '../../i18n/locales';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { LocalizedLink } from '../atoms/LocalizedLink';
import styles from './PolicyText.module.css';

/**
 * A policy page's text. Above a translation it says that the Japanese version
 * prevails, and links to it; until the owner writes the page, it says that it
 * is being prepared. This is the only place the site puts HTML from the API
 * in a page as it is: the API renders it from Markdown and lets only safe
 * tags through (packages/api store/application/policy-html.ts).
 */
export function PolicyText({ policy, page }: { policy: PolicyKind; page: PolicyPage }) {
  const text = useMessages().policyPage;
  if (page.html === null) return <p className={styles.pending}>{text.pending}</p>;
  return (
    <>
      {page.translated && (
        <div className={styles.translation}>
          <p>{text.translationNote}</p>
          <LocalizedLink to={paths.policy(policy)} locale="ja" variant="category">
            {text.japaneseVersion}
          </LocalizedLink>
        </div>
      )}
      <div
        lang={htmlLang(page.contentLocale)}
        className={styles.text}
        dangerouslySetInnerHTML={{ __html: page.html }}
      />
    </>
  );
}
