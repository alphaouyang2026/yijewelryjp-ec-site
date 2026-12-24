import { useId } from 'react';
import { useMessages } from '../../i18n/useMessages';
import { paths, POLICIES } from '../../paths';
import { LocalizedLink } from '../atoms/LocalizedLink';
import styles from './PolicyPageLinks.module.css';

/** Links to where the admin edits each policy page. */
export function PolicyPageLinks() {
  const messages = useMessages();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <h2 id={headingId} className={styles.title}>
        {messages.admin.settings.policiesTitle}
      </h2>
      <ul className={styles.links}>
        {POLICIES.map((policy) => (
          <li key={policy}>
            <LocalizedLink to={paths.adminPolicy(policy)} variant="buttonOutline">
              {messages.policyPage.titles[policy]}
            </LocalizedLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
