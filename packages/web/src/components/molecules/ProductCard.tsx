import type { ProductSummary } from '../../api';
import { formatYen } from '../../i18n/format';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { LocalizedLink } from '../atoms/LocalizedLink';
import { Photo } from '../atoms/Photo';
import { PhotoPlaceholder } from '../atoms/PhotoPlaceholder';
import { Price } from '../atoms/Price';
import { StockBadge } from '../atoms/StockBadge';
import styles from './ProductCard.module.css';

/**
 * A product in a grid, linking to its page: its main photo (or the photo's
 * place, if it has none), name, lowest price (marked
 * as a starting price when its sizes cost different amounts) and, when it is
 * low or sold out, its stock status. `headingLevel` fits the page's outline.
 * A `large` card is as tall as its box, its photo taking what the text leaves.
 */
export function ProductCard({
  product,
  headingLevel,
  large = false,
}: {
  product: ProductSummary;
  headingLevel: 2 | 3;
  large?: boolean;
}) {
  const text = useMessages();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const amount = formatYen(product.priceYen);

  const shape = large ? 'fill' : 'product';

  return (
    <LocalizedLink to={paths.product(product.slug)} variant="card" className={large ? styles.large : undefined}>
      <div className={styles.photo}>
        {product.photo ? (
          <Photo src={product.photo.url} alt={product.photo.alt} shape={shape} />
        ) : (
          <PhotoPlaceholder shape={shape} />
        )}
        {product.stockStatus !== 'in_stock' && (
          <span className={styles.badge}>
            <StockBadge status={product.stockStatus} text={text.stockStatus[product.stockStatus]} />
          </span>
        )}
      </div>
      <div className={styles.text}>
        <Heading className={styles.name}>{product.name}</Heading>
        <Price amount={product.priceVaries ? text.price.from(amount) : amount} taxNote={text.price.taxIncluded} />
      </div>
    </LocalizedLink>
  );
}
