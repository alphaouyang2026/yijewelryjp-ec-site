import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { html } from 'hono/html';
import Stripe from 'stripe';
import { listen } from './listen';

/** The store's own secrets at the stand-in. */
export const STRIPE_SECRET_KEY = 'sk_test_e2e';
export const STRIPE_WEBHOOK_SECRET = 'whsec_e2e';

type Line = { name: string; variant: string; unitAmount: number; quantity: number };
type Refund = { id: string; amount: number; status: 'succeeded' | 'pending' | 'failed'; reason?: string; metadata: Record<string, string> };
type Session = {
  id: string;
  orderId: string;
  locale: string;
  lines: Line[];
  shipping: { name: string; amount: number };
  successUrl: string;
  cancelUrl: string;
  status: 'open' | 'complete' | 'expired';
  refunds: Refund[];
};

/**
 * A stand-in for Stripe, as far as the store uses it: its API (the store's
 * real Stripe adapter sends its requests to `fetch`), its hosted payment page
 * (on an origin of its own, so the browser really leaves the shop and comes
 * back), and its events, signed and posted to the shop's webhook over HTTP.
 * Tests act as the customer on the payment page, and through this object as
 * Stripe itself or as the owner on Stripe's dashboard.
 *
 * It is not Stripe: that the store and the real service agree is checked by
 * hand on staging, in Stripe's test mode (#19).
 */
export async function openStripe({ webhookUrl }: { webhookUrl: string }) {
  const sessions = new Map<string, Session>();
  const events: { type: string; object: object }[] = [];
  let holding = false;
  let refundAnswer: 'succeeds' | 'pends' | 'refuses' = 'succeeds';
  const server = await listen();
  const url = `http://127.0.0.1:${server.port}`;
  const signer = new Stripe(STRIPE_SECRET_KEY);

  const totalOf = (session: Session) =>
    session.lines.reduce((sum, line) => sum + line.unitAmount * line.quantity, session.shipping.amount);
  const refundedOf = (session: Session) =>
    session.refunds.filter(({ status }) => status !== 'failed').reduce((sum, { amount }) => sum + amount, 0);
  const sessionOf = (orderId: string) => {
    const session = [...sessions.values()].find((candidate) => candidate.orderId === orderId);
    if (!session) throw new Error(`Stripe has no checkout session for order ${orderId}`);
    return session;
  };
  const chargeOf = (session: Session) => ({
    id: `ch_${session.id}`,
    object: 'charge',
    amount: totalOf(session),
    amount_refunded: refundedOf(session),
    metadata: { orderId: session.orderId },
  });
  const refundObject = (session: Session, { reason, ...refund }: Refund) => ({
    ...refund,
    object: 'refund',
    currency: 'jpy',
    charge: `ch_${session.id}`,
    payment_intent: `pi_${session.id}`,
    ...(reason && { failure_reason: reason }),
  });
  const sessionObject = (session: Session) => ({
    id: session.id,
    object: 'checkout.session',
    currency: 'jpy',
    status: session.status,
    url: `${url}/pay/${session.id}`,
    payment_status: session.status === 'complete' ? 'paid' : 'unpaid',
    payment_intent: session.status === 'complete' ? `pi_${session.id}` : null,
    metadata: { orderId: session.orderId },
  });

  /** Posts the events not delivered yet to the shop's webhook, oldest first. The shop must take each. */
  async function deliverEvents() {
    for (let event = events.shift(); event; event = events.shift()) {
      const status = await deliver(event);
      if (status !== 200) throw new Error(`The shop answered ${status} to ${event.type}`);
    }
  }

  async function deliver({ type, object }: { type: string; object: object }): Promise<number> {
    const payload = JSON.stringify({ id: `evt_${randomUUID()}`, object: 'event', type, data: { object } });
    const signature = await signer.webhooks.generateTestHeaderStringAsync({ payload, secret: STRIPE_WEBHOOK_SECRET });
    const res = await fetch(webhookUrl, { method: 'POST', body: payload, headers: { 'stripe-signature': signature } });
    return res.status;
  }

  const refund = (session: Session, amount: number, status: Refund['status'], metadata: Record<string, string> = {}) => {
    const made: Refund = { id: `re_${randomUUID()}`, amount, status, metadata };
    session.refunds.push(made);
    events.push({ type: 'charge.refunded', object: chargeOf(session) });
    return made;
  };

  // --- The API ---------------------------------------------------------------

  const refuse = (message: string) => Response.json({ error: { type: 'invalid_request_error', message } }, { status: 400 });

  const api = new Hono()
    .post('/v1/checkout/sessions', async (c) => {
      const form = new URLSearchParams(await c.req.text());
      const text = (key: string) => {
        const value = form.get(key);
        if (value === null) throw new Error(`The checkout session has no ${key}`);
        return value;
      };
      if (text('currency') !== 'jpy') return refuse('The shop sells in yen.');
      const lines: Line[] = [];
      for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) {
        const price = `line_items[${i}][price_data]`;
        lines.push({
          name: text(`${price}[product_data][name]`),
          variant: text(`${price}[product_data][description]`),
          unitAmount: Number(text(`${price}[unit_amount]`)),
          quantity: Number(text(`line_items[${i}][quantity]`)),
        });
      }
      const rate = 'shipping_options[0][shipping_rate_data]';
      const session: Session = {
        id: `cs_test_${randomUUID()}`,
        orderId: text('metadata[orderId]'),
        locale: text('locale'),
        lines,
        shipping: { name: text(`${rate}[display_name]`), amount: Number(text(`${rate}[fixed_amount][amount]`)) },
        successUrl: text('success_url'),
        cancelUrl: text('cancel_url'),
        status: 'open',
        refunds: [],
      };
      sessions.set(session.id, session);
      return c.json(sessionObject(session));
    })
    .get('/v1/checkout/sessions/:id', (c) => {
      const session = sessions.get(c.req.param('id'));
      return session ? c.json(sessionObject(session)) : refuse('No such checkout session');
    })
    .post('/v1/checkout/sessions/:id/expire', (c) => {
      const session = sessions.get(c.req.param('id'));
      if (session?.status !== 'open') return refuse('Only open sessions can be expired.');
      session.status = 'expired';
      return c.json(sessionObject(session));
    })
    .get('/v1/charges/:id', (c) => {
      const session = sessions.get(c.req.param('id').replace(/^ch_/, ''));
      return session ? c.json(chargeOf(session)) : refuse('No such charge');
    })
    .get('/v1/refunds', (c) => {
      const session = sessions.get((c.req.query('payment_intent') ?? '').replace(/^pi_/, ''));
      if (!session) return refuse('No such payment');
      const data = session.refunds.map((made) => refundObject(session, made));
      return c.json({ object: 'list', url: '/v1/refunds', has_more: false, data });
    })
    .post('/v1/refunds', async (c) => {
      const form = new URLSearchParams(await c.req.text());
      const session = sessions.get((form.get('payment_intent') ?? '').replace(/^pi_/, ''));
      const left = session ? totalOf(session) - refundedOf(session) : 0;
      if (!session || left <= 0 || refundAnswer === 'refuses') return refuse('The payment cannot be refunded.');
      const made = refund(session, left, refundAnswer === 'pends' ? 'pending' : 'succeeded', {
        orderId: form.get('metadata[orderId]') ?? '',
      });
      return c.json(refundObject(session, made));
    });

  // --- The payment page ------------------------------------------------------

  const yen = (amount: number) => `¥${amount.toLocaleString('ja-JP')}`;

  server.answerWith(
    new Hono()
      .get('/pay/:id', (c) => {
        const session = sessions.get(c.req.param('id'));
        if (session?.status !== 'open') return c.text('This payment page has expired.', 410);
        const field = (name: string, label: string) => html`<p><label>${label} <input name="${name}" required /></label></p>`;
        return c.html(html`<!doctype html>
          <html lang="${session.locale}">
            <title>Stripe stand-in</title>
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <h1>Payment</h1>
            <ul aria-label="Order">
              ${session.lines.map((line) => html`<li>${line.name} / ${line.variant} / ${yen(line.unitAmount)} × ${line.quantity}</li>`)}
              <li>${session.shipping.name} / ${yen(session.shipping.amount)}</li>
            </ul>
            <p>Total <strong>${yen(totalOf(session))}</strong></p>
            <form method="post">
              ${field('email', 'Email')} ${field('phone', 'Phone')} ${field('name', 'Name')} ${field('postal_code', 'Postal code')}
              ${field('state', 'Prefecture')} ${field('city', 'City')} ${field('line1', 'Address')}
              <button>Pay</button>
            </form>
            <a href="${session.cancelUrl}">Back</a>
          </html>`);
      })
      .post('/pay/:id', async (c) => {
        const session = sessions.get(c.req.param('id'));
        if (session?.status !== 'open') return c.text('This payment page has expired.', 410);
        const { email, phone, name, ...address } = (await c.req.parseBody()) as Record<string, string>;
        session.status = 'complete';
        events.push({
          type: 'checkout.session.completed',
          object: {
            ...sessionObject(session),
            customer_details: { email, phone },
            collected_information: { shipping_details: { name, address: { country: 'JP', line2: null, ...address } } },
          },
        });
        if (!holding) await deliverEvents();
        return c.redirect(session.successUrl, 303);
      }).fetch,
  );

  return {
    url,
    /** What the store's Stripe adapter sends its requests with. */
    fetch: ((input, init) => Promise.resolve(api.fetch(new Request(input, init)))) as typeof fetch,
    /** From now on payments are reported only by `deliverEvents`, as when Stripe's events are late. */
    holdEvents() {
      holding = true;
    },
    deliverEvents,
    /** The payment page of the order expires unpaid, and Stripe reports it. */
    async expire(orderId: string) {
      const session = sessionOf(orderId);
      session.status = 'expired';
      events.push({ type: 'checkout.session.expired', object: sessionObject(session) });
      await deliverEvents();
    },
    /** How Stripe answers the store's refunds from now on. */
    answerRefunds(answer: typeof refundAnswer) {
      refundAnswer = answer;
    },
    /** The order's pending refunds succeed. */
    settleRefunds(orderId: string) {
      for (const made of sessionOf(orderId).refunds) if (made.status === 'pending') made.status = 'succeeded';
    },
    /** The owner refunds part of the order on Stripe's dashboard, and Stripe reports it. */
    async refundOnDashboard(orderId: string, amount: number) {
      refund(sessionOf(orderId), amount, 'succeeded');
      await deliverEvents();
    },
    /** The order's last refund fails after all, as the customer's card was cancelled, and Stripe reports it. */
    async failLastRefund(orderId: string) {
      const session = sessionOf(orderId);
      const failed = session.refunds.at(-1);
      if (!failed) throw new Error(`Order ${orderId} has no refund`);
      failed.status = 'failed';
      failed.reason = 'expired_or_canceled_card';
      events.push({ type: 'refund.failed', object: refundObject(session, failed) });
      await deliverEvents();
    },
    /** How much of the order's payment Stripe has refunded, in yen. */
    refunded: (orderId: string) => refundedOf(sessionOf(orderId)),
    close: () => server.close(),
  };
}

export type StripeStandIn = Awaited<ReturnType<typeof openStripe>>;
