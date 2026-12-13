import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import * as z from 'zod';
import { jsonBody } from '../../interface/json-body';
import { localeQuery } from '../../interface/locale-query';
import type { CancelOrder, SendCancellationNotice } from '../application/cancel-order';
import {
  CARRIERS,
  ORDER_STATUSES,
  type GetAdminOrder,
  type ListAdminOrders,
  type ResolveRefundFailures,
  type SendShippingNotice,
  type ShipOrder,
} from '../application/manage-orders';

/** The list's optional status; any other value gets 400 invalid_query. */
const orderListQuery = zValidator('query', z.object({ status: z.enum(ORDER_STATUSES).optional() }), (result, c) => {
  if (!result.success) return c.json({ error: 'invalid_query' } as const, 400);
});

/** Carriers' names and tracking numbers are short; Japanese carriers' numbers have at most 12 to 16 digits. */
const SHIPMENT_TEXT_MAX = 40;

const shipmentText = z
  .string({ error: 'required' })
  .trim()
  .max(SHIPMENT_TEXT_MAX, { error: 'too_long' });

/**
 * What the shipment form sends, its texts trimmed: the order's version the
 * owner saw, the carrier, its name for 'other' (required then, and ignored
 * for any other), and the tracking number. Each error is a field error code.
 */
const shipmentBody = jsonBody(
  z
    .object({
      version: z.number({ error: 'invalid' }).int({ error: 'invalid' }),
      carrier: z.enum(CARRIERS, { error: 'invalid' }),
      carrierName: shipmentText.optional(),
      trackingNumber: shipmentText.min(1, { error: 'required' }),
    })
    .superRefine((shipment, context) => {
      if (shipment.carrier === 'other' && !shipment.carrierName) {
        context.addIssue({ code: 'custom', path: ['carrierName'], message: 'required' });
      }
    }),
);

/** What a change that only confirms what the owner saw sends: the order's version. */
const versionBody = jsonBody(z.object({ version: z.number({ error: 'invalid' }).int({ error: 'invalid' }) }));

/** The admin's orders, behind the owner-only guard (mounted in the admin route group). */
export function adminOrderRoutes(useCases: {
  listAdminOrders: ListAdminOrders;
  getAdminOrder: GetAdminOrder;
  shipOrder: ShipOrder;
  sendShippingNotice: SendShippingNotice;
  cancelOrder: CancelOrder;
  sendCancellationNotice: SendCancellationNotice;
  resolveRefundFailures: ResolveRefundFailures;
}) {
  return (
    new Hono()
      .get('/', orderListQuery, async (c) => c.json(await useCases.listAdminOrders(c.req.valid('query')), 200))
      .get('/:orderNumber', localeQuery, async (c) => {
        const order = await useCases.getAdminOrder({
          orderNumber: c.req.param('orderNumber'),
          locale: c.req.valid('query').locale,
        });
        return order ? c.json(order, 200) : c.json({ error: 'not_found' } as const, 404);
      })
      // The answer is the shipped order, its texts in the requested locale.
      .post('/:orderNumber/shipment', localeQuery, shipmentBody, async (c) => {
        const shipping = await useCases.shipOrder({
          orderNumber: c.req.param('orderNumber'),
          ...c.req.valid('json'),
          locale: c.req.valid('query').locale,
        });
        switch (shipping.outcome) {
          case 'shipped':
            return c.json(shipping.order, 200);
          case 'not_found':
            return c.json({ error: 'not_found' } as const, 404);
          case 'stale':
            return c.json({ error: 'stale_version' } as const, 409);
          case 'invalid_status_transition':
            return c.json({ error: 'invalid_status_transition' } as const, 409);
        }
      })
      // Sends again a shipping notice that could not be sent; the answer is the order, as for shipping it.
      .post('/:orderNumber/shipping-notice', localeQuery, async (c) => {
        const sending = await useCases.sendShippingNotice({
          orderNumber: c.req.param('orderNumber'),
          locale: c.req.valid('query').locale,
        });
        switch (sending.outcome) {
          case 'sent':
            return c.json(sending.order, 200);
          case 'not_found':
            return c.json({ error: 'not_found' } as const, 404);
          case 'invalid_status_transition':
            return c.json({ error: 'invalid_status_transition' } as const, 409);
        }
      })
      // Cancels a paid order, refunding it in full, or continues its cancellation. The answer is the order:
      // 200 once cancelled, 202 while the refund is not confirmed (the owner continues it later).
      .post('/:orderNumber/cancellation', localeQuery, versionBody, async (c) => {
        const cancelling = await useCases.cancelOrder({
          orderNumber: c.req.param('orderNumber'),
          version: c.req.valid('json').version,
          locale: c.req.valid('query').locale,
        });
        switch (cancelling.outcome) {
          case 'cancelled':
            return c.json(cancelling.order, 200);
          case 'processing':
            return c.json(cancelling.order, 202);
          case 'not_found':
            return c.json({ error: 'not_found' } as const, 404);
          case 'stale':
            return c.json({ error: 'stale_version' } as const, 409);
          case 'invalid_status_transition':
            return c.json({ error: 'invalid_status_transition' } as const, 409);
          case 'refund_refused':
            return c.json({ error: 'refund_refused' } as const, 502);
        }
      })
      // Sends again a cancellation notice that could not be sent; the answer is the order.
      .post('/:orderNumber/cancellation-notice', localeQuery, async (c) => {
        const sending = await useCases.sendCancellationNotice({
          orderNumber: c.req.param('orderNumber'),
          locale: c.req.valid('query').locale,
        });
        switch (sending.outcome) {
          case 'sent':
            return c.json(sending.order, 200);
          case 'not_found':
            return c.json({ error: 'not_found' } as const, 404);
          case 'invalid_status_transition':
            return c.json({ error: 'invalid_status_transition' } as const, 409);
        }
      })
      // Marks the order's failed refunds resolved, once the owner refunded the customer another way
      // (not while the order is being cancelled: continuing the cancellation resolves them).
      .post('/:orderNumber/refund-failures/resolution', localeQuery, versionBody, async (c) => {
        const resolving = await useCases.resolveRefundFailures({
          orderNumber: c.req.param('orderNumber'),
          version: c.req.valid('json').version,
          locale: c.req.valid('query').locale,
        });
        switch (resolving.outcome) {
          case 'resolved':
            return c.json(resolving.order, 200);
          case 'not_found':
            return c.json({ error: 'not_found' } as const, 404);
          case 'stale':
            return c.json({ error: 'stale_version' } as const, 409);
          case 'invalid_status_transition':
            return c.json({ error: 'invalid_status_transition' } as const, 409);
        }
      })
  );
}
