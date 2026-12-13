import { useState } from 'react';
import { useLoaderData } from 'react-router';
import { useAdminChanges } from '../../../../adminChanges';
import type { FieldErrors } from '../../../../adminForms';
import { api, type AdminOrder } from '../../../../api';
import { carrierNameOf } from '../../../../carriers';
import { formatDateTime, formatYen } from '../../../../i18n/format';
import type { Locale } from '../../../../i18n/locales';
import type { Messages } from '../../../../i18n/messages/ja';
import { useLocale } from '../../../../i18n/useLocale';
import { useMessages } from '../../../../i18n/useMessages';
import { paths } from '../../../../paths';
import { Button } from '../../../atoms/Button';
import { LocalizedLink } from '../../../atoms/LocalizedLink';
import { Notice } from '../../../atoms/Notice';
import { AdminPageHeading } from '../../../molecules/AdminPageHeading';
import { DetailList } from '../../../molecules/DetailList';
import { ShippingAddress } from '../../../molecules/ShippingAddress';
import { AdminChangeNotice } from '../../../organisms/AdminChangeNotice';
import { CancelOrderPanel } from '../../../organisms/CancelOrderPanel';
import { OrderLines } from '../../../organisms/OrderLines';
import { RefundFailureList } from '../../../organisms/RefundFailureList';
import { ShipmentForm, type ShipmentValues } from '../../../organisms/ShipmentForm';
import { useCsrfHeaders } from '../adminSession';
import type { adminOrderLoader } from './adminOrderLoader';

/**
 * One order, in any status: when it was placed, its status, the locale the
 * customer ordered in and how to reach them, how it shipped, how much was
 * refunded and which refunds failed, its lines and amounts, and where it
 * ships. A paid order has the form that ships it and the way to cancel it,
 * refunding it in full; while its cancellation is in progress, the way to
 * continue it. A shipped or cancelled one whose notice could not be sent has
 * the way to send it again; failed refunds, the way to mark them resolved.
 */
export function AdminOrderPage() {
  const { order } = useLoaderData<typeof adminOrderLoader>();
  const messages = useMessages();
  const text = messages.admin;
  const detail = text.order;
  const locale = useLocale();
  const headers = useCsrfHeaders();
  const changes = useAdminChanges<
    'shipped' | 'noticeSent' | 'cancelled' | 'cancellationNoticeSent' | 'refundFailuresResolved'
  >();
  const [errors, setErrors] = useState<FieldErrors>({});

  const param = { orderNumber: order.orderNumber };
  const query = { locale };
  const ship = ({ carrier, carrierName, trackingNumber }: ShipmentValues) =>
    changes.send(
      () =>
        api.admin.orders[':orderNumber'].shipment.$post(
          {
            param,
            query,
            json: { version: order.version, carrier, trackingNumber, ...(carrier === 'other' && { carrierName }) },
          },
          { headers },
        ),
      { done: 'shipped', onStored: () => setErrors({}), onInvalid: setErrors },
    );
  // The API answers 200 also when the mail service fails the notice again: the order says whether it went.
  const sendNotice = () =>
    changes.send(() => api.admin.orders[':orderNumber']['shipping-notice'].$post({ param, query }, { headers }), {
      done: 'noticeSent',
      succeeded: (stored) => (stored as AdminOrder).shippingNoticeSent,
    });

  // 202 while the refund is not confirmed, 502 when the payment service refuses it: the notice says so.
  const cancel = () =>
    changes.send(
      () =>
        api.admin.orders[':orderNumber'].cancellation.$post(
          { param, query, json: { version: order.version } },
          { headers },
        ),
      { done: 'cancelled' },
    );
  const sendCancellationNotice = () =>
    changes.send(() => api.admin.orders[':orderNumber']['cancellation-notice'].$post({ param, query }, { headers }), {
      done: 'cancellationNoticeSent',
      succeeded: (stored) => (stored as AdminOrder).cancellationNoticeSent,
    });
  const resolveRefundFailures = () =>
    changes.send(
      () =>
        api.admin.orders[':orderNumber']['refund-failures'].resolution.$post(
          { param, query, json: { version: order.version } },
          { headers },
        ),
      { done: 'refundFailuresResolved' },
    );

  async function reload() {
    setErrors({});
    await changes.reload();
  }

  return (
    <>
      <AdminPageHeading title={detail.title(order.orderNumber)}>
        <LocalizedLink to={paths.adminOrders()} variant="buttonOutline">
          {detail.back}
        </LocalizedLink>
      </AdminPageHeading>
      <AdminChangeNotice
        notice={changes.notice}
        doneText={{
          shipped: detail.shipped,
          noticeSent: detail.noticeSent,
          cancelled: detail.cancelled,
          cancellationNoticeSent: detail.cancellationNoticeSent,
          refundFailuresResolved: detail.refundFailuresResolved,
        }}
        staleText={detail.stale}
        problemText={{ processing: detail.cancelProcessing, refundRefused: detail.refundRefused }}
        onReload={reload}
      />
      <DetailList
        details={[
          { term: detail.placedAt, value: formatDateTime(order.placedAt, locale) },
          { term: detail.status, value: text.orderStatus[order.status] },
          { term: detail.orderedIn, value: text.localizedText[order.orderedIn] },
          { term: detail.email, value: order.email ?? detail.none },
          { term: detail.phone, value: order.phone ?? detail.none },
          ...shipmentDetails(order, messages, locale),
          ...(order.refundedYen > 0 ? [{ term: detail.refunded, value: formatYen(order.refundedYen) }] : []),
        ]}
      />
      {order.refundFailures.length > 0 && (
        <RefundFailureList
          failures={order.refundFailures}
          cancelling={order.cancelling}
          busy={changes.busy}
          onResolve={resolveRefundFailures}
        />
      )}
      {order.cancelling && (
        <Notice tone="problem">
          <span>{detail.cancelling}</span>
          <Button variant="secondary" disabled={changes.busy} onClick={cancel}>
            {detail.continueCancel}
          </Button>
        </Notice>
      )}
      {order.status === 'cancelled' && !order.cancellationNoticeSent && (
        <Notice tone="problem">
          <span>{detail.cancellationNoticeUnsent}</span>
          <Button variant="secondary" disabled={changes.busy} onClick={sendCancellationNotice}>
            {detail.sendCancellationNotice}
          </Button>
        </Notice>
      )}
      {order.unreturnedLines.length > 0 && (
        <Notice tone="problem">
          <div>
            <p>{detail.unreturned}</p>
            <ul>
              {order.unreturnedLines.map((line) => (
                <li key={line.sku}>{detail.unreturnedLine(line.name, line.variantLabel, line.quantity)}</li>
              ))}
            </ul>
          </div>
        </Notice>
      )}
      {order.shipment && !order.shippingNoticeSent && (
        <Notice tone="problem">
          <span>{detail.noticeUnsent}</span>
          <Button variant="secondary" disabled={changes.busy} onClick={sendNotice}>
            {detail.sendNotice}
          </Button>
        </Notice>
      )}
      {order.status === 'paid' && !order.cancelling && (
        <>
          <ShipmentForm errors={errors} submitting={changes.busy} onSubmit={ship} />
          <CancelOrderPanel totalYen={order.totalYen} busy={changes.busy} onCancel={cancel} />
        </>
      )}
      <OrderLines order={order} />
      <ShippingAddress address={order.shippingAddress} />
    </>
  );
}

/** How the order shipped, as details: its carrier by name, its tracking number and when; none before it ships. */
function shipmentDetails(order: AdminOrder, messages: Messages, locale: Locale) {
  const { shipment } = order;
  if (!shipment) return [];
  const detail = messages.admin.order;
  return [
    { term: detail.carrier, value: carrierNameOf(shipment, messages.carriers) },
    { term: detail.trackingNumber, value: shipment.trackingNumber },
    { term: detail.shippedAt, value: formatDateTime(shipment.shippedAt, locale) },
  ];
}
