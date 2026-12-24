import type { AppType, CsrfHeader } from '@yi/api';
import { hc, type InferRequestType, type InferResponseType } from 'hono/client';

/** Typed client for the API, which is served under /api on the site's own origin. */
export const api = hc<AppType>(window.location.origin).api;

// Response types come from the API's routes; never redeclare them by hand.
export type HomeData = InferResponseType<typeof api.home.$get, 200>;
export type Category = HomeData['categories'][number];
export type ProductSummary = HomeData['newArrivals'][number];
export type FeaturedProduct = NonNullable<HomeData['featured']>;
export type StockStatus = ProductSummary['stockStatus'];

export type ProductList = InferResponseType<typeof api.products.$get, 200>;
export type ProductSort = NonNullable<InferRequestType<typeof api.products.$get>['query']['sort']>;

export type ProductPage = InferResponseType<(typeof api.products)[':slug']['$get'], 200>;
export type ProductDetail = ProductPage['product'];
export type Variant = ProductDetail['variants'][number];
/** A product photo as the store shows it: its URL, and its alt text in the page's locale. */
export type ProductPhoto = ProductDetail['photos'][number];

/** What every store page shows of the store settings: the shipping rates and the contact email. */
export type StoreInfo = InferResponseType<typeof api.store.$get, 200>;
/** The tokushoho notice (特定商取引法に基づく表記), in Japanese in every locale. */
export type Tokushoho = InferResponseType<typeof api.tokushoho.$get, 200>;
/** A policy page's text in the page's locale, or in Japanese without a translation: safe HTML, null until it is written. */
export type PolicyPage = InferResponseType<(typeof api.policies)[':policy']['$get'], 200>;

/** The customer's cart, its lines checked against the catalog, with the amounts the API computed. */
export type Cart = InferResponseType<typeof api.cart.$get, 200>;
export type CartLine = Cart['lines'][number];
/** Why a cart line is not as the customer left it (sold out, no longer sold, fewer in stock, a new price). */
export type CartNotice = CartLine['notices'][number];
/** Why adding to the cart changed nothing (409). */
export type CartAddRefusal = InferResponseType<typeof api.cart.lines.$post, 409>;
/** Why changing a cart line's quantity changed nothing (409). */
export type CartQuantityRefusal = InferResponseType<(typeof api.cart.lines)[':lineId']['$put'], 409>;

/** Why checkout did not start (409): the cart is empty, or some lines cannot be bought as they are. */
export type CheckoutRefusal = InferResponseType<typeof api.checkout.$post, 409>;
/** The order the thank-you page shows. */
export type CheckoutOrder = InferResponseType<(typeof api.checkout.orders)[':orderId']['$get'], 200>;
/** An order as the order page shows it: its lines, amounts and the tax they include, and where it ships. */
export type OrderPage = InferResponseType<(typeof api.orders)[':orderId']['$get'], 200>;

export type AdminSession = InferResponseType<typeof api.admin.session.$get, 200>;

export type AdminProductList = InferResponseType<typeof api.admin.products.$get, 200>;
export type AdminProductSummary = AdminProductList['products'][number];
export type ProductStatus = AdminProductSummary['status'];
export type AdminProduct = InferResponseType<(typeof api.admin.products)[':slug']['$get'], 200>;
export type NewProduct = InferRequestType<typeof api.admin.products.$post>['json'];
export type ProductEdit = InferRequestType<(typeof api.admin.products)[':slug']['$put']>['json'];
export type PhotoUpload = InferResponseType<(typeof api.admin)['photo-uploads']['$post'], 200>;
export type AdminCategoryList = InferResponseType<typeof api.admin.categories.$get, 200>;
export type AdminOrderList = InferResponseType<typeof api.admin.orders.$get, 200>;
export type AdminOrderSummary = AdminOrderList['orders'][number];
export type OrderStatus = AdminOrderSummary['status'];
export type AdminOrder = InferResponseType<(typeof api.admin.orders)[':orderNumber']['$get'], 200>;
export type Carrier = NonNullable<AdminOrder['shipment']>['carrier'];
/** Why a refund of an order's payment failed, as the payment service reports it. */
export type RefundFailureReason = AdminOrder['refundFailures'][number]['reason'];
export type AdminCategory = AdminCategoryList['categories'][number];

export type AdminStoreSettings = InferResponseType<typeof api.admin.settings.$get, 200>;
export type StoreSettingsEdit = InferRequestType<typeof api.admin.settings.$put>['json'];
export type AdminPolicyPage = InferResponseType<(typeof api.admin.policies)[':policy']['$get'], 200>;

/** The answer (400) to an admin form with invalid fields: each field's error code, by its path in the request body. */
export type InvalidInput =
  | InferResponseType<typeof api.admin.products.$post, 400>
  | InferResponseType<typeof api.admin.settings.$put, 400>;
export type FieldErrorCode = InvalidInput['fields'][number]['code'];
/** The answer (409) to a change made from an outdated version of what it changes. */
export type StaleVersion = InferResponseType<(typeof api.admin.products)[':slug']['$put'], 409>;

/** The header the admin's data-changing requests carry the session's CSRF token in. */
export const CSRF_HEADER: CsrfHeader = 'X-CSRF-Token';
