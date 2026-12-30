import { useId } from 'react';
import { useLoaderData } from 'react-router';
import { BRAND_NAME } from '../../../brand';
import { useMessages } from '../../../i18n/useMessages';
import { paths } from '../../../paths';
import { LocalizedLink } from '../../atoms/LocalizedLink';
import { SectionHeading } from '../../molecules/SectionHeading';
import { CategoryGrid } from '../../organisms/CategoryGrid';
import { FeaturedProduct } from '../../organisms/FeaturedProduct';
import { HeroCarousel } from '../../organisms/HeroCarousel';
import { ProductGrid } from '../../organisms/ProductGrid';
import { ServiceInfo } from '../../organisms/ServiceInfo';
import { StoreLayout } from '../../templates/StoreLayout';
import { useStoreFrame } from '../store/storeFrame';
import styles from './HomePage.module.css';
import type { homeLoader } from './homeLoader';

/** The home page (spec #1 首页结构): the main visual's slides, categories, new arrivals, the featured product, service info. */
export function HomePage() {
  const { categories, newArrivals, featured } = useLoaderData<typeof homeLoader>();
  const text = useMessages().home;
  const frame = useStoreFrame();
  const newArrivalsHeadingId = useId();

  return (
    <StoreLayout categories={categories} {...frame}>
      <title>{BRAND_NAME}</title>
      <HeroCarousel categories={categories} />
      {categories.length > 0 && <CategoryGrid categories={categories} />}
      <section aria-labelledby={newArrivalsHeadingId} className={styles.section}>
        <SectionHeading id={newArrivalsHeadingId} label={text.newArrivalsLabel} title={text.newArrivalsTitle} />
        <div className={styles.products}>
          <ProductGrid products={newArrivals} emptyText={text.noNewArrivals} headingLevel={3} layout="showcase" />
        </div>
        {newArrivals.length > 0 && (
          <div className={styles.more}>
            <LocalizedLink to={paths.products} variant="more">
              {text.allNewArrivals}
            </LocalizedLink>
          </div>
        )}
      </section>
      {featured && <FeaturedProduct product={featured} />}
      <ServiceInfo store={frame.store} />
    </StoreLayout>
  );
}
