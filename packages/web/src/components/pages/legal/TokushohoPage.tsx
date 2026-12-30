import { useLoaderData } from 'react-router';
import { BRAND_NAME } from '../../../brand';
import { useMessages } from '../../../i18n/useMessages';
import { paths } from '../../../paths';
import { SectionHeading } from '../../molecules/SectionHeading';
import { LegalNav } from '../../organisms/LegalNav';
import { TokushohoTable } from '../../organisms/TokushohoTable';
import { StoreLayout } from '../../templates/StoreLayout';
import { useStoreFrame } from '../store/storeFrame';
import styles from './LegalPage.module.css';
import type { tokushohoLoader } from './tokushohoLoader';

/** The tokushoho notice (特定商取引法に基づく表記), from the store settings: titled in the page's locale, its content in Japanese. */
export function TokushohoPage() {
  const { items, categories } = useLoaderData<typeof tokushohoLoader>();
  const text = useMessages().tokushohoPage;
  return (
    <StoreLayout categories={categories} {...useStoreFrame()}>
      <title>{`${text.title} | ${BRAND_NAME}`}</title>
      <div className={styles.page}>
        <SectionHeading level={1} label={text.label} title={text.title} />
        <div className={styles.columns}>
          <LegalNav current={paths.tokushoho} />
          <div className={styles.text}>
            <TokushohoTable items={items} />
          </div>
        </div>
      </div>
    </StoreLayout>
  );
}
