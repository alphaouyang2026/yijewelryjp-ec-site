import { File as NodeFile } from 'node:buffer';
import type { AdminUnauthorized, PolicyKind } from '@yi/api';
import type { InferResponseType } from 'hono/client';
import { http, HttpResponse } from 'msw/http';
import {
  api,
  type AdminCategory,
  type AdminCategoryList,
  type AdminOrder,
  type AdminOrderList,
  type AdminPolicyPage,
  type AdminProduct,
  type AdminProductList,
  type AdminSession,
  type AdminStoreSettings,
  type Cart,
  type CartAddRefusal,
  type CartQuantityRefusal,
  type CheckoutOrder,
  type CheckoutRefusal,
  type HomeData,
  type InvalidInput,
  type OrderPage,
  type PhotoUpload,
  type PolicyPage,
  type ProductList,
  type ProductPage,
  type StaleVersion,
  type StoreInfo,
  type Tokushoho,
} from '../api';
import type { Locale } from '../i18n/locales';

// Mock bodies are typed by the API's own route types, so they cannot drift from the real responses.

export const emptyHomeData: HomeData = { featured: null, newArrivals: [], categories: [] };

const unsupportedLocaleBody = { error: 'unsupported_locale', supportedLocales: ['ja', 'zh', 'en'] };
const unsupportedLocale: InferResponseType<typeof api.home.$get, 400> = unsupportedLocaleBody;
const notFound: InferResponseType<(typeof api.products)[':slug']['$get'], 404> = { error: 'not_found' };

const productsUrl = api.products.$url().href;

const unauthorized: AdminUnauthorized = { error: 'unauthorized' };

type AdminSignedOut = InferResponseType<(typeof api.admin)['sign-out']['$post'], 200>;

const adminProductsUrl = api.admin.products.$url().href;
const adminCategoriesUrl = api.admin.categories.$url().href;
const adminOrdersUrl = api.admin.orders.$url().href;

/**
 * How a mocked admin change answers: 200 (or 201 for creating) with the
 * stored product or category, 202 with it while still processing (a refund
 * not confirmed yet), 400 with field errors, 409 when made from an outdated
 * version (or deleting a category that has products), or 502 when the payment service refused a refund.
 */
export type AdminChangeReply<Changed extends Record<string, unknown>> =
  | { status: 200 | 201 | 202; body: Changed }
  | { status: 400; body: InvalidInput }
  | { status: 409; body: StaleVersion | { error: 'invalid_status_transition' } | { error: 'category_in_use' } }
  | { status: 502; body: { error: 'refund_refused' } };

const reply = <Changed extends Record<string, unknown>>({ status, body }: AdminChangeReply<Changed>) => HttpResponse.json(body, { status });

/**
 * An empty cart, as GET /api/cart answers without a cart cookie: no lines,
 * nothing to pay, ¥20,000 to go to free shipping (the API tests' rates).
 */
export const emptyCart: Cart = {
  lines: [],
  quantity: 0,
  subtotalYen: 0,
  shippingYen: 0,
  totalYen: 0,
  freeShippingThresholdYen: 20_000,
  freeShippingRemainingYen: 20_000,
};

/** The store's information, as GET /api/store answers once the owner has entered a contact email. */
export const storeInfo: StoreInfo = {
  shippingFeeYen: 800,
  freeShippingThresholdYen: 20_000,
  contactEmail: 'contact@yijewelry.test',
};

/** The policy pages' routes; the typed client names only those with a policy, not /api/policies itself. */
const policiesUrl = `${new URL(api.home.$url().href).origin}/api/policies`;
const adminPoliciesUrl = `${new URL(api.home.$url().href).origin}/api/admin/policies`;

type CartAddNotFound = InferResponseType<typeof api.cart.lines.$post, 404>;
type CartLineNotInCart = InferResponseType<(typeof api.cart.lines)[':lineId']['$put'], 404>;

/**
 * How a mocked cart change answers: 200 with the whole cart after the change,
 * or the refusal the API answers with (409, or 404 for a product or line it
 * does not know).
 */
export type CartChangeReply<Refusal, NotFound = never> =
  | { status: 200; body: Cart }
  | { status: 409; body: Refusal }
  | { status: 404; body: NotFound };

const cartLinesUrl = api.cart.lines.$url().href;

/**
 * How a mocked checkout answers: 200 with the payment page's URL, 409 with
 * why it did not start, or 502/503 when the payment service failed or other
 * checkouts kept getting in the way.
 */
export type CheckoutReply =
  | { status: 200; body: { url: string } }
  | { status: 409; body: CheckoutRefusal }
  | { status: 502; body: { error: 'payment_unavailable' } }
  | { status: 503; body: { error: 'checkout_busy' } };

const checkoutOrdersUrl = `${api.checkout.$url().href}/orders`;

/** The order page's route; the typed client names only /api/orders/:orderId, not /api/orders itself. */
const ordersUrl = `${new URL(api.home.$url().href).origin}/api/orders`;

/** Where mocked upload forms post photos: photo storage (S3 in production). */
export const PHOTO_STORAGE_URL = 'https://yijewelry-photos.s3.ap-northeast-1.amazonaws.com/';

/** An upload form for a photo with `key`, as POST /api/admin/photo-uploads returns it. */
export function photoUploadForm(key: string, contentType = 'image/jpeg'): PhotoUpload {
  return {
    key,
    url: `/${key}`,
    upload: { url: PHOTO_STORAGE_URL, fields: { key, 'Content-Type': contentType, Policy: 'cG9saWN5', 'X-Amz-Signature': 'abc' } },
  };
}

/**
 * The form a request posted. Node's parser makes its files with the global
 * File, which it needs to be Node's, not jsdom's (see test/setup.ts); so
 * Node's stands in while it parses.
 */
async function formDataOf(request: Request): Promise<FormData> {
  const jsdomFile = globalThis.File;
  globalThis.File = NodeFile as unknown as typeof File;
  try {
    return await request.formData();
  } finally {
    globalThis.File = jsdomFile;
  }
}

/** A signed-in owner's session, as GET /api/admin/session returns it. */
export const ownerSession: AdminSession = { owner: { email: 'owner@yijewelry.test' }, csrfToken: 'csrf-token-1' };

/** The store settings, as the admin edits them, with nothing the tokushoho notice lacks but the returns policy. */
export const storeSettings: AdminStoreSettings = {
  shippingFeeYen: 800,
  freeShippingThresholdYen: 20_000,
  contactEmail: 'contact@yijewelry.test',
  ownerNoticeLocale: 'ja',
  tokushoho: {
    sellerName: 'Y&I株式会社',
    representative: '山田 太郎',
    address: '東京都渋谷区神宮前1-2-3',
    phone: '03-1234-5678',
    extraCharges: 'なし',
    paymentMethods: 'クレジットカード',
    paymentTiming: 'ご注文時',
    deliveryTiming: '3営業日以内に発送',
    returns: '',
  },
  missingFromTokushoho: ['returns'],
  version: 3,
};

/** MSW handlers for the API routes, at the URLs the RPC client calls. */
export const mockApi = {
  /** Answers home data requests with `data`, whatever their locale. */
  home: (data: HomeData) => http.get(api.home.$url().href, () => HttpResponse.json(data)),

  /** Answers home data requests with the data for the requested locale, as the API does; 400 for any other locale. */
  homeByLocale: (dataByLocale: Record<Locale, HomeData>) =>
    http.get(api.home.$url().href, ({ request }) => {
      const locale = new URL(request.url).searchParams.get('locale');
      const data = Object.hasOwn(dataByLocale, locale ?? '') ? dataByLocale[locale as Locale] : undefined;
      return data ? HttpResponse.json(data) : HttpResponse.json(unsupportedLocale, { status: 400 });
    }),

  /**
   * Answers product list requests with `list`, or 404 when it is null (an
   * unknown category). `requests` collects each request's URL, so a test can
   * check the query the page sent.
   */
  productList: (list: ProductList | null, requests: URL[] = []) =>
    http.get(productsUrl, ({ request }) => {
      requests.push(new URL(request.url));
      return list ? HttpResponse.json(list) : HttpResponse.json(notFound, { status: 404 });
    }),

  /** Answers admin session requests with `session`, or 401 when it is null (not signed in). */
  adminSession: (session: AdminSession | null) =>
    http.get(api.admin.session.$url().href, () =>
      session ? HttpResponse.json(session) : HttpResponse.json(unauthorized, { status: 401 }),
    ),

  /** Answers admin session requests with a server error, as when the API is unavailable. */
  adminSessionFails: () =>
    http.get(api.admin.session.$url().href, () => HttpResponse.json({ error: 'internal' }, { status: 500 })),

  /**
   * Answers sign-out requests with `signedOut`, or 401 when it is null (the
   * session had already ended). `requests` collects each request, so a test
   * can check its query and headers.
   */
  adminSignOut: (signedOut: AdminSignedOut | null, requests: Request[] = []) =>
    http.post(api.admin['sign-out'].$url().href, ({ request }) => {
      requests.push(request);
      return signedOut ? HttpResponse.json(signedOut) : HttpResponse.json(unauthorized, { status: 401 });
    }),

  /** The next sign-out request fails as if the network were down; later ones go on to other handlers. */
  adminSignOutUnreachable: () => http.post(api.admin['sign-out'].$url().href, () => HttpResponse.error(), { once: true }),

  /**
   * Answers the admin's product list requests with `list`. `requests`
   * collects each request's URL, so a test can check the query the page sent.
   */
  adminProducts: (list: AdminProductList, requests: URL[] = []) =>
    http.get(adminProductsUrl, ({ request }) => {
      requests.push(new URL(request.url));
      return HttpResponse.json(list);
    }),

  /**
   * Answers the admin's order list requests with `list`. `requests` collects
   * each request's URL, so a test can check the query the page sent.
   */
  adminOrders: (list: AdminOrderList, requests: URL[] = []) =>
    http.get(adminOrdersUrl, ({ request }) => {
      requests.push(new URL(request.url));
      return HttpResponse.json(list);
    }),

  /**
   * Answers the admin's requests for an order with `order` (or what it
   * returns at the time, for an order that changes) for its number, 404 for
   * any other. `requests` collects each request's URL.
   */
  adminOrder: (order: AdminOrder | (() => AdminOrder), requests: URL[] = []) =>
    http.get(`${adminOrdersUrl}/:orderNumber`, ({ request, params }) => {
      requests.push(new URL(request.url));
      const current = typeof order === 'function' ? order() : order;
      return params.orderNumber === current.orderNumber
        ? HttpResponse.json(current)
        : HttpResponse.json(notFound, { status: 404 });
    }),

  /**
   * Answers requests to ship an order with `answer` (or what it returns,
   * called for each request); `requests` collects each request.
   */
  adminShipOrder: (answer: AdminChangeReply<AdminOrder> | (() => AdminChangeReply<AdminOrder>), requests: Request[] = []) =>
    http.post(`${adminOrdersUrl}/:orderNumber/shipment`, ({ request }) => {
      requests.push(request);
      return reply(typeof answer === 'function' ? answer() : answer);
    }),

  /** Answers requests to send an order's shipping notice again with `answer` (or what it returns); `requests` collects each. */
  adminSendShippingNotice: (
    answer: AdminChangeReply<AdminOrder> | (() => AdminChangeReply<AdminOrder>),
    requests: Request[] = [],
  ) =>
    http.post(`${adminOrdersUrl}/:orderNumber/shipping-notice`, ({ request }) => {
      requests.push(request);
      return reply(typeof answer === 'function' ? answer() : answer);
    }),

  /** Answers requests to cancel an order (or continue cancelling it) with `answer` (or what it returns); `requests` collects each. */
  adminCancelOrder: (answer: AdminChangeReply<AdminOrder> | (() => AdminChangeReply<AdminOrder>), requests: Request[] = []) =>
    http.post(`${adminOrdersUrl}/:orderNumber/cancellation`, ({ request }) => {
      requests.push(request);
      return reply(typeof answer === 'function' ? answer() : answer);
    }),

  /** Answers requests to send an order's cancellation notice again with `answer` (or what it returns); `requests` collects each. */
  adminSendCancellationNotice: (
    answer: AdminChangeReply<AdminOrder> | (() => AdminChangeReply<AdminOrder>),
    requests: Request[] = [],
  ) =>
    http.post(`${adminOrdersUrl}/:orderNumber/cancellation-notice`, ({ request }) => {
      requests.push(request);
      return reply(typeof answer === 'function' ? answer() : answer);
    }),

  /** Answers requests to mark an order's failed refunds resolved with `answer` (or what it returns); `requests` collects each. */
  adminResolveRefundFailures: (
    answer: AdminChangeReply<AdminOrder> | (() => AdminChangeReply<AdminOrder>),
    requests: Request[] = [],
  ) =>
    http.post(`${adminOrdersUrl}/:orderNumber/refund-failures/resolution`, ({ request }) => {
      requests.push(request);
      return reply(typeof answer === 'function' ? answer() : answer);
    }),

  /**
   * Answers the admin's requests for a product with `product` (or what it
   * returns at the time, for a product that changes) for its slug; 404 for any other.
   */
  adminProduct: (product: AdminProduct | (() => AdminProduct)) =>
    http.get(`${adminProductsUrl}/:slug`, ({ params }) => {
      const current = typeof product === 'function' ? product() : product;
      return params.slug === current.slug ? HttpResponse.json(current) : HttpResponse.json(notFound, { status: 404 });
    }),

  /** Answers the admin's category list requests with `list` (or what it returns at the time, for a list that changes). */
  adminCategories: (list: AdminCategoryList | (() => AdminCategoryList)) =>
    http.get(adminCategoriesUrl, () => HttpResponse.json(typeof list === 'function' ? list() : list)),

  /** Answers requests to create a product with `answer`; `requests` collects each request. */
  adminCreateProduct: (answer: AdminChangeReply<AdminProduct>, requests: Request[] = []) =>
    http.post(adminProductsUrl, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /** Answers requests to edit a product with `answer`; `requests` collects each request. */
  adminEditProduct: (answer: AdminChangeReply<AdminProduct>, requests: Request[] = []) =>
    http.put(`${adminProductsUrl}/:slug`, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /** Answers requests to list, unlist, archive or restore a product with `answer`; `requests` collects each request. */
  adminChangeProductStatus: (answer: AdminChangeReply<AdminProduct>, requests: Request[] = []) =>
    http.post(`${adminProductsUrl}/:slug/:change`, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /**
   * Answers requests for photo upload forms with `answers` in turn (the last
   * one again once they run out): an upload form, or 400 with field errors.
   * `requests` collects each request.
   */
  adminPhotoUploads: (answers: (PhotoUpload | InvalidInput)[], requests: Request[] = []) =>
    http.post(api.admin['photo-uploads'].$url().href, ({ request }) => {
      requests.push(request);
      const answer = answers[Math.min(requests.length, answers.length) - 1];
      return answer && 'error' in answer ? HttpResponse.json(answer, { status: 400 }) : HttpResponse.json(answer);
    }),

  /**
   * Answers uploads to photo storage with `status` (S3 answers 204 to an
   * upload it takes). `uploads` collects each upload's form.
   */
  photoStorage: (status: number, uploads: FormData[] = []) =>
    http.post(PHOTO_STORAGE_URL, async ({ request }) => {
      uploads.push(await formDataOf(request));
      return new HttpResponse(null, { status });
    }),

  /** Answers requests to create a category with `answer`; `requests` collects each request. */
  adminCreateCategory: (answer: AdminChangeReply<Omit<AdminCategory, 'displayName'>>, requests: Request[] = []) =>
    http.post(adminCategoriesUrl, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /** Answers requests to rename a category with `answer`; `requests` collects each request. */
  adminRenameCategory: (answer: AdminChangeReply<Omit<AdminCategory, 'displayName'>>, requests: Request[] = []) =>
    http.put(`${adminCategoriesUrl}/:slug`, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /**
   * Answers requests to delete a category with `answer` (also 404 for one that
   * is gone, or 500), once `until` resolves if given; `requests` collects each request.
   */
  adminDeleteCategory: (
    answer:
      | AdminChangeReply<{ slug: string }>
      | { status: 404; body: typeof notFound }
      | { status: 500; body: { error: 'internal' } },
    requests: Request[] = [],
    until?: Promise<void>,
  ) =>
    http.delete(`${adminCategoriesUrl}/:slug`, async ({ request }) => {
      requests.push(request);
      await until;
      return HttpResponse.json(answer.body, { status: answer.status });
    }),

  /** Answers requests to reorder the categories with `answer`; `requests` collects each request. */
  adminReorderCategories: (answer: AdminChangeReply<AdminCategoryList>, requests: Request[] = []) =>
    http.put(api.admin['category-order'].$url().href, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /** Answers requests for the store's information with `info`, or a server error when it is null. test/server.ts answers with `storeInfo` unless a test says otherwise. */
  store: (info: StoreInfo | null) =>
    http.get(api.store.$url().href, () =>
      info ? HttpResponse.json(info) : HttpResponse.json({ error: 'internal' }, { status: 500 }),
    ),

  /** Answers requests for the tokushoho notice with `notice`. */
  tokushoho: (notice: Tokushoho) => http.get(api.tokushoho.$url().href, () => HttpResponse.json(notice)),

  /** Answers requests for the policy page `policy` with `page`, 404 for any other. `requests` collects each request's URL. */
  policyPage: (policy: PolicyKind, page: PolicyPage, requests: URL[] = []) =>
    http.get(`${policiesUrl}/:policy`, ({ request, params }) => {
      requests.push(new URL(request.url));
      return params.policy === policy ? HttpResponse.json(page) : HttpResponse.json(notFound, { status: 404 });
    }),

  /** Answers the admin's requests for the store settings with `settings` (or what it returns at the time). */
  adminSettings: (settings: AdminStoreSettings | (() => AdminStoreSettings)) =>
    http.get(api.admin.settings.$url().href, () =>
      HttpResponse.json(typeof settings === 'function' ? settings() : settings),
    ),

  /** Answers requests to save the store settings with `answer`; `requests` collects each request. */
  adminEditSettings: (answer: AdminChangeReply<AdminStoreSettings>, requests: Request[] = []) =>
    http.put(api.admin.settings.$url().href, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /** Answers the admin's requests for a policy page with `page` (or what it returns at the time) for its name, 404 for any other. */
  adminPolicy: (page: AdminPolicyPage | (() => AdminPolicyPage)) =>
    http.get(`${adminPoliciesUrl}/:policy`, ({ params }) => {
      const current = typeof page === 'function' ? page() : page;
      return params.policy === current.policy ? HttpResponse.json(current) : HttpResponse.json(notFound, { status: 404 });
    }),

  /** Answers requests to save a policy page with `answer`; `requests` collects each request. */
  adminEditPolicy: (answer: AdminChangeReply<AdminPolicyPage>, requests: Request[] = []) =>
    http.put(`${adminPoliciesUrl}/:policy`, ({ request }) => {
      requests.push(request);
      return reply(answer);
    }),

  /**
   * Answers cart requests with `cart` (or what it returns at the time, for a
   * cart that changes). `requests` collects each request's URL, so a test can
   * check the locale the page asked for. test/server.ts answers with an empty
   * cart unless a test says otherwise.
   */
  cart: (cart: Cart | (() => Cart), requests: URL[] = []) =>
    http.get(api.cart.$url().href, ({ request }) => {
      requests.push(new URL(request.url));
      return HttpResponse.json(typeof cart === 'function' ? cart() : cart);
    }),

  /** Answers cart requests with a server error, as when the API is unavailable. */
  cartFails: () => http.get(api.cart.$url().href, () => HttpResponse.json({ error: 'internal' }, { status: 500 })),

  /** Answers requests to add to the cart with `answer`; `requests` collects each request. */
  cartAdd: (answer: CartChangeReply<CartAddRefusal, CartAddNotFound>, requests: Request[] = []) =>
    http.post(cartLinesUrl, ({ request }) => {
      requests.push(request);
      return HttpResponse.json(answer.body, { status: answer.status });
    }),

  /** The next request to add to the cart fails as if the network were down; later ones go on to other handlers. */
  cartAddUnreachable: () => http.post(cartLinesUrl, () => HttpResponse.error(), { once: true }),

  /** Answers requests to change a cart line's quantity with `answer`; `requests` collects each request. */
  cartSetQuantity: (answer: CartChangeReply<CartQuantityRefusal, CartLineNotInCart>, requests: Request[] = []) =>
    http.put(`${cartLinesUrl}/:lineId`, ({ request }) => {
      requests.push(request);
      return HttpResponse.json(answer.body, { status: answer.status });
    }),

  /** Answers requests to remove a cart line with `cart`, the cart without it; `requests` collects each request. */
  cartRemove: (cart: Cart, requests: Request[] = []) =>
    http.delete(`${cartLinesUrl}/:lineId`, ({ request }) => {
      requests.push(request);
      return HttpResponse.json(cart);
    }),

  /** Answers requests to start checkout with `answer`; `requests` collects each request's URL. */
  checkout: (answer: CheckoutReply, requests: URL[] = []) =>
    http.post(api.checkout.$url().href, ({ request }) => {
      requests.push(new URL(request.url));
      return HttpResponse.json(answer.body, { status: answer.status });
    }),

  /** The next request to start checkout fails as if the network were down; later ones go on to other handlers. */
  checkoutUnreachable: () => http.post(api.checkout.$url().href, () => HttpResponse.error(), { once: true }),

  /**
   * Answers the thank-you page's requests for the order with `order` (or what
   * it returns at the time, for an order that changes) when they name its
   * number with `token`; 404 for any other. `requests` collects each request's URL.
   */
  checkoutOrder: (order: CheckoutOrder | (() => CheckoutOrder), token: string, requests: URL[] = []) =>
    http.get(`${checkoutOrdersUrl}/:orderId`, ({ request, params }) => {
      requests.push(new URL(request.url));
      const current = typeof order === 'function' ? order() : order;
      const found = params.orderId === current.orderNumber && new URL(request.url).searchParams.get('token') === token;
      return found ? HttpResponse.json(current) : HttpResponse.json(notFound, { status: 404 });
    }),

  /**
   * Answers the order page's requests for the order with `order` when they
   * name its number with `token`; 404 for any other. `requests` collects each request's URL.
   */
  orderPage: (order: OrderPage, token: string, requests: URL[] = []) =>
    http.get(`${ordersUrl}/:orderId`, ({ request, params }) => {
      requests.push(new URL(request.url));
      const found = params.orderId === order.orderNumber && new URL(request.url).searchParams.get('token') === token;
      return found ? HttpResponse.json(order) : HttpResponse.json(notFound, { status: 404 });
    }),

  /** Answers requests to cancel a checkout with `status` (204 when cancelled); `requests` collects each request. */
  checkoutCancel: (status: 204 | 404 | 502, requests: Request[] = []) =>
    http.post(`${checkoutOrdersUrl}/:orderId/cancel`, ({ request }) => {
      requests.push(request);
      if (status === 204) return new HttpResponse(null, { status });
      return HttpResponse.json(status === 404 ? notFound : { error: 'payment_unavailable' }, { status });
    }),

  /**
   * Answers product page requests with the page for the requested slug (from
   * what `pages` returns at the time, for pages that change); 404 for any other product.
   */
  productPages: (pages: Record<string, ProductPage> | (() => Record<string, ProductPage>)) =>
    http.get(`${productsUrl}/:slug`, ({ params }) => {
      const page = (typeof pages === 'function' ? pages() : pages)[String(params.slug)];
      return page ? HttpResponse.json(page) : HttpResponse.json(notFound, { status: 404 });
    }),
};
