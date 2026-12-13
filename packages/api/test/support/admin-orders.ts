import { assert } from 'vitest';
import { checkedOut, deliver, type Api, type Locale } from './shopping';

// What the owner does to orders in the admin, as the API's tests of
// cancelling orders and of refund failures share them.

export type Owner = Awaited<ReturnType<Api['owner']>>;

/** What the owner does to orders in the admin, on `api`. */
export function adminActions(api: Api) {
  return {
    /** A customer checks out (one ring, unless `lines`) and pays: its order number, token and checkout session. */
    async paidOrder(options?: Parameters<typeof checkedOut>[1]) {
      const checkout = await checkedOut(api, options);
      await deliver(api, api.payments.pay(checkout.session.id));
      return checkout;
    },

    /** The order as the admin shows it. */
    async adminOrder(owner: Owner, orderNumber: string) {
      const res = await owner.client.api.admin.orders[':orderNumber'].$get({
        param: { orderNumber },
        query: { locale: 'ja' },
      });
      assert(res.status === 200);
      return res.json();
    },

    /** The owner cancels the order (or continues cancelling it) from `version`, the answer in `locale`. */
    cancel(owner: Owner, orderNumber: string, version: number, locale: Locale = 'ja') {
      return owner.client.api.admin.orders[':orderNumber'].cancellation.$post(
        { param: { orderNumber }, query: { locale }, json: { version } },
        { headers: owner.headers },
      );
    },

    /** The owner ships the order from `version`. */
    ship(owner: Owner, orderNumber: string, version: number) {
      return owner.client.api.admin.orders[':orderNumber'].shipment.$post(
        { param: { orderNumber }, query: { locale: 'ja' }, json: { version, carrier: 'yamato', trackingNumber: '1' } },
        { headers: owner.headers },
      );
    },

    /** The owner marks the order's refund failures resolved from `version`. */
    resolve(owner: Owner, orderNumber: string, version: number) {
      return owner.client.api.admin.orders[':orderNumber']['refund-failures'].resolution.$post(
        { param: { orderNumber }, query: { locale: 'ja' }, json: { version } },
        { headers: owner.headers },
      );
    },
  };
}
