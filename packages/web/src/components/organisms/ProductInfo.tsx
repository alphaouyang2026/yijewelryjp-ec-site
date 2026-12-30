import { useState } from 'react';
import type { CartAddRefusal, ProductDetail, StoreInfo } from '../../api';
import { formatYen } from '../../i18n/format';
import type { Messages } from '../../i18n/messages/ja';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import { Button } from '../atoms/Button';
import { LocalizedLink } from '../atoms/LocalizedLink';
import { Notice } from '../atoms/Notice';
import { Price } from '../atoms/Price';
import { StockBadge } from '../atoms/StockBadge';
import { Breadcrumb } from '../molecules/Breadcrumb';
import { DetailList } from '../molecules/DetailList';
import { Disclosure } from '../molecules/Disclosure';
import { QuantityStepper } from '../molecules/QuantityStepper';
import { VariantChoice } from '../molecules/VariantChoice';
import styles from './ProductInfo.module.css';
import { shippingText } from './shippingText';

/** How adding to the cart ended: added, refused by the API, or failed (the API did not answer, or did not know the size). */
export type AddToCartResult = { outcome: 'added' } | { outcome: 'refused'; refusal: CartAddRefusal } | { outcome: 'failed' };

/**
 * A product page's text side: where the page is, name, the chosen size's
 * price and stock, description, the size choice, the quantity and the button
 * that adds them to the cart (on phones, a bar that stays at the bottom of
 * the screen), details, and what shipping costs by the store settings. The first size in stock is chosen at first;
 * when every size is sold out, none is, the product shows SOLD OUT and cannot
 * be added. `onAddToCart` adds the chosen size; `adding` is true until
 * `addResult` says how that ended. Render it with `key={product.slug}` so
 * another product starts afresh.
 */
export function ProductInfo({
  product,
  store,
  onAddToCart,
  adding,
  addResult,
}: {
  product: ProductDetail;
  store: StoreInfo | null;
  onAddToCart: (sku: string, quantity: number) => void;
  adding: boolean;
  addResult: AddToCartResult | null;
}) {
  const text = useMessages();
  const [chosenSku, setChosenSku] = useState(
    () => product.variants.find((variant) => variant.stockStatus !== 'sold_out')?.sku,
  );
  const [quantity, setQuantity] = useState(1);
  const chosen = product.variants.find((variant) => variant.sku === chosenSku);
  const shown = chosen ?? product.variants[0];
  const canAdd = chosen !== undefined && chosen.stockStatus !== 'sold_out';
  const stockStatus = chosen?.stockStatus ?? 'sold_out';
  const details = [
    { term: text.productDetails.materials, value: product.materials },
    { term: text.productDetails.dimensions, value: product.dimensions },
    { term: text.productDetails.weight, value: product.weight },
    { term: text.productDetails.care, value: product.care },
  ];

  return (
    <div className={styles.info}>
      <Breadcrumb
        links={product.category ? [{ to: paths.category(product.category.slug), text: product.category.name }] : []}
      />
      <h1 className={styles.name}>{product.name}</h1>
      {shown && <Price amount={formatYen(shown.priceYen)} taxNote={text.price.taxIncluded} size="detail" />}
      <p className={styles.description}>{product.description}</p>
      <VariantChoice variants={product.variants} chosen={chosenSku} onChoose={setChosenSku}>
        <StockBadge status={stockStatus} text={text.stockStatus[stockStatus]} />
      </VariantChoice>
      <div className={styles.purchase}>
        {addResult && (
          <div className={styles.notice}>
            <AddToCartNotice result={addResult} />
          </div>
        )}
        <QuantityStepper value={quantity} onChange={setQuantity} disabled={!canAdd} />
        <Button
          variant="primary"
          className={styles.addToCart}
          disabled={!canAdd || adding}
          onClick={() => chosen && onAddToCart(chosen.sku, quantity)}
        >
          {text.productPage.addToCart}
        </Button>
      </div>
      {store !== null && store.freeShippingThresholdYen > 0 && (
        <p className={styles.freeShipping}>{text.productPage.freeShipping(formatYen(store.freeShippingThresholdYen))}</p>
      )}
      <div className={styles.more}>
        {details.some((detail) => detail.value !== null) && (
          <Disclosure title={text.productPage.detailsTitle}>
            <DetailList details={details} />
          </Disclosure>
        )}
        <Disclosure title={text.policyPage.titles['shipping-returns']}>
          <div className={styles.shipping}>
            <p>{shippingText(text.home, store)}</p>
            <p>{text.productPage.returnsText}</p>
            <LocalizedLink to={paths.policy('shipping-returns')} variant="category">
              {text.policyPage.titles['shipping-returns']}
            </LocalizedLink>
          </div>
        </Disclosure>
      </div>
    </div>
  );
}

/** What adding to the cart came to: added, with a link to the cart, or why not. */
function AddToCartNotice({ result }: { result: AddToCartResult }) {
  const text = useMessages().productPage;
  if (result.outcome === 'added') {
    return (
      <Notice tone="done">
        {text.added}
        <LocalizedLink to={paths.cart} variant="category">
          {text.viewCart}
        </LocalizedLink>
      </Notice>
    );
  }
  return <Notice tone="problem">{result.outcome === 'refused' ? refusalText(result.refusal, text) : text.addFailed}</Notice>;
}

function refusalText(refusal: CartAddRefusal, text: Messages['productPage']): string {
  switch (refusal.error) {
    case 'sold_out':
      return text.soldOut;
    case 'exceeds_available':
      return text.exceedsAvailable(refusal.availableStock);
    case 'cart_full':
      return text.cartFull(refusal.maxLines);
    case 'cart_too_large':
      return text.cartTooLarge;
  }
}
