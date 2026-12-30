import { useLoaderData } from 'react-router';
import { BRAND_NAME } from '../../../brand';
import { useMessages } from '../../../i18n/useMessages';
import { paths } from '../../../paths';
import { SectionHeading } from '../../molecules/SectionHeading';
import { LegalNav } from '../../organisms/LegalNav';
import { PolicyText } from '../../organisms/PolicyText';
import { StoreLayout } from '../../templates/StoreLayout';
import { useStoreFrame } from '../store/storeFrame';
import styles from './LegalPage.module.css';
import type { policyLoader } from './policyLoader';

/** A policy page (privacy policy, terms of use, shipping and returns), as the owner wrote it in the admin. */
export function PolicyPage() {
  const { policy, page, categories } = useLoaderData<ReturnType<typeof policyLoader>>();
  const text = useMessages().policyPage;
  return (
    <StoreLayout categories={categories} {...useStoreFrame()}>
      <title>{`${text.titles[policy]} | ${BRAND_NAME}`}</title>
      <div className={styles.page}>
        <SectionHeading level={1} label={text.label} title={text.titles[policy]} />
        <div className={styles.columns}>
          <LegalNav current={paths.policy(policy)} />
          <div className={styles.text}>
            <PolicyText policy={policy} page={page} />
          </div>
        </div>
      </div>
    </StoreLayout>
  );
}
