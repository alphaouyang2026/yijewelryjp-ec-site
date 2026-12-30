import { useId } from 'react';
import { useLoaderData } from 'react-router';
import { BRAND_NAME } from '../../../brand';
import { carrierNameOf } from '../../../carriers';
import { formatDateTime } from '../../../i18n/format';
import { useLocale } from '../../../i18n/useLocale';
import { useMessages } from '../../../i18n/useMessages';
import { DetailList } from '../../molecules/DetailList';
import { OrderSteps } from '../../molecules/OrderSteps';
import { SectionHeading } from '../../molecules/SectionHeading';
import { ShippingAddress } from '../../molecules/ShippingAddress';
import { OrderLines } from '../../organisms/OrderLines';
import { StoreLayout } from '../../templates/StoreLayout';
import { useStoreFrame } from '../store/storeFrame';
import styles from './OrderPage.module.css';
import type { orderLoader } from './orderLoader';

/**
 * The order page, which the order confirmation email links to (no account,
 * only the link's token): the order's number, when it was placed, its status
 * (and once it ships, the carrier and tracking number), its lines and
 * amounts, and where it ships.
 */
export function OrderPage() {
  const { order, categories } = useLoaderData<typeof orderLoader>();
  const messages = useMessages();
  const text = messages.orderPage;
  const locale = useLocale();
  const deliveryTitleId = useId();

  return (
    <StoreLayout categories={categories} {...useStoreFrame()}>
      <title>{`${text.title} | ${BRAND_NAME}`}</title>
      <meta name="robots" content="noindex" />
      <div className={styles.band}>
        <div className={styles.heading}>
          <SectionHeading level={1} label={text.label} title={text.title} />
          <dl className={styles.facts}>
            <div>
              <dt>{text.orderNumber}</dt>
              <dd>{order.orderNumber}</dd>
            </div>
            <div>
              <dt>{text.placedAt}</dt>
              <dd>{formatDateTime(order.placedAt, locale)}</dd>
            </div>
            <div>
              <dt>{text.status}</dt>
              <dd>{messages.checkout.statuses[order.status]}</dd>
            </div>
          </dl>
          {(order.status === 'paid' || order.status === 'shipped') && <OrderSteps status={order.status} />}
        </div>
      </div>
      <div className={styles.page}>
        <OrderLines order={order} />
        <div className={styles.side}>
          {order.shipment && (
            <section aria-labelledby={deliveryTitleId} className={styles.delivery}>
              <h2 id={deliveryTitleId} className={styles.title}>
                {text.delivery}
              </h2>
              <DetailList
                details={[
                  { term: text.carrier, value: carrierNameOf(order.shipment, messages.carriers) },
                  { term: text.trackingNumber, value: order.shipment.trackingNumber },
                ]}
              />
            </section>
          )}
          <ShippingAddress address={order.shippingAddress} />
          <p className={styles.questions}>{text.questions}</p>
        </div>
      </div>
    </StoreLayout>
  );
}
