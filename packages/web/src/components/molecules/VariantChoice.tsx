import { useId, type ReactNode } from 'react';
import type { Variant } from '../../api';
import { useMessages } from '../../i18n/useMessages';
import { ChoiceChip } from '../atoms/ChoiceChip';
import styles from './VariantChoice.module.css';

/**
 * The product's sizes as one choice; sold-out sizes cannot be chosen.
 * `chosen` is the chosen size's SKU, if any. `children` (the stock status)
 * goes beside the choice's name.
 */
export function VariantChoice({
  variants,
  chosen,
  onChoose,
  children,
}: {
  variants: Variant[];
  chosen: string | undefined;
  onChoose: (sku: string) => void;
  children?: ReactNode;
}) {
  const text = useMessages().productPage;
  const labelId = useId();
  const groupName = useId();

  return (
    <div role="radiogroup" aria-labelledby={labelId} className={styles.choice}>
      <div className={styles.top}>
        <p id={labelId} className={styles.label}>
          {text.sizeChoice}
        </p>
        {children}
      </div>
      <div className={styles.chips}>
        {variants.map((variant) => (
          <ChoiceChip
            key={variant.sku}
            name={groupName}
            value={variant.sku}
            checked={variant.sku === chosen}
            disabled={variant.stockStatus === 'sold_out'}
            onChoose={onChoose}
          >
            {variant.label}
          </ChoiceChip>
        ))}
      </div>
    </div>
  );
}
