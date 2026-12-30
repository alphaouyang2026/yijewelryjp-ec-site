import type { ProductSummary } from '../../api';
import { ProductCard } from '../molecules/ProductCard';
import styles from './ProductGrid.module.css';

/** How many products the `showcase` layout takes: one large, with two rows of two beside it. */
const SHOWCASE_SIZE = 5;

/**
 * Products as a grid of cards, 2 across on phones, or `emptyText` when there
 * are none. On desktop they are 4 across, and on tablets a `list` is 3;
 * `showcase` shows the first product large, once there are enough to fill the
 * space beside it.
 */
export function ProductGrid({
  products,
  emptyText,
  headingLevel,
  layout = 'list',
}: {
  products: ProductSummary[];
  emptyText: string;
  headingLevel: 2 | 3;
  layout?: 'list' | 'row' | 'showcase';
}) {
  if (products.length === 0) return <p className={styles.empty}>{emptyText}</p>;
  const showcase = layout === 'showcase' && products.length === SHOWCASE_SIZE;
  const columns = layout === 'list' ? styles.list : styles.row;
  return (
    <ul className={[styles.grid, columns, showcase ? styles.showcase : ''].filter(Boolean).join(' ')}>
      {products.map((product, index) => (
        <li key={product.slug}>
          <ProductCard product={product} headingLevel={headingLevel} large={showcase && index === 0} />
        </li>
      ))}
    </ul>
  );
}
