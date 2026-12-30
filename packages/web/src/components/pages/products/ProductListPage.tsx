import { useLoaderData } from 'react-router';
import { BRAND_NAME } from '../../../brand';
import { useMessages } from '../../../i18n/useMessages';
import { SortOptions } from '../../molecules/SortOptions';
import { CategoryBanner } from '../../organisms/CategoryBanner';
import { ProductGrid } from '../../organisms/ProductGrid';
import { StoreLayout } from '../../templates/StoreLayout';
import { useStoreFrame } from '../store/storeFrame';
import styles from './ProductListPage.module.css';
import type { productListLoader } from './productListLoader';

/** Every listed product, or one category's, under its picture, with how many there are and the sort options. */
export function ProductListPage() {
  const { list, sort, category } = useLoaderData<typeof productListLoader>();
  const text = useMessages().productList;

  return (
    <StoreLayout categories={list.categories} {...useStoreFrame()}>
      <title>{`${list.category?.name ?? text.allTitle} | ${BRAND_NAME}`}</title>
      <CategoryBanner category={list.category} />
      <div className={styles.page}>
        <div className={styles.toolbar}>
          <p className={styles.count}>{text.count(list.products.length)}</p>
          <SortOptions category={category} current={sort} />
        </div>
        <ProductGrid products={list.products} emptyText={text.empty} headingLevel={2} />
      </div>
    </StoreLayout>
  );
}
