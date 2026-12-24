import type { Locale } from '../../shared-kernel/locale';
import { MAX_PAYMENT_YEN, yen, type Money } from '../../shared-kernel/money';

/** What shipping costs: the fee (tax-inclusive), and the subtotal from which shipping is free. */
export type ShippingRates = { readonly fee: Money; readonly freeShippingThreshold: Money };

/** The shipping rates until the owner saves the settings, unless an entry point configures others. */
export const DEFAULT_SHIPPING_RATES: ShippingRates = { fee: yen(800), freeShippingThreshold: yen(20_000) };

/** The most a shipping fee or threshold can be, in yen: the most one payment can be. */
export const MAX_SETTING_YEN = MAX_PAYMENT_YEN;

/** The items of the tokushoho notice the owner writes, in the notice's order. All are in Japanese only. */
export const TOKUSHOHO_FIELDS = [
  /** 販売業者 */
  'sellerName',
  /** 運営統括責任者 */
  'representative',
  /** 所在地 */
  'address',
  /** 電話番号 */
  'phone',
  /** 商品代金以外の必要料金 (other than shipping, which the notice states by itself) */
  'extraCharges',
  /** 支払方法 */
  'paymentMethods',
  /** 支払時期 */
  'paymentTiming',
  /** 引渡時期 */
  'deliveryTiming',
  /** 返品・交換・キャンセル */
  'returns',
] as const;

export type TokushohoField = (typeof TOKUSHOHO_FIELDS)[number];

/** What the owner wrote for the tokushoho notice; an item is '' until they do. */
export type TokushohoInfo = Readonly<Record<TokushohoField, string>>;

/** The store settings the owner edits in the admin. */
export type StoreSettings = {
  readonly shippingRates: ShippingRates;
  /** The address customers write to, shown in the store; undefined until the owner enters it. */
  readonly contactEmail: string | undefined;
  /** The locale of the emails the owner gets (new orders, failed refunds). */
  readonly ownerNoticeLocale: Locale;
  readonly tokushoho: TokushohoInfo;
  /** 0 until the settings are first saved, one more with each save. A change is saved only onto the version it was made from. */
  readonly version: number;
};

export interface StoreSettingsRepository {
  /** The settings as last saved; undefined if they never were. */
  find(): Promise<StoreSettings | undefined>;
  /**
   * Stores `settings` as the next version and returns them as stored;
   * 'stale' (and nothing stored) if the stored ones are no longer at
   * `settings.version`.
   */
  save(settings: StoreSettings): Promise<StoreSettings | 'stale'>;
}

/** What each deployment configures for the store, which the owner cannot change in the admin. */
export type StoreConfig = {
  /** The shipping rates until the owner saves the settings. */
  readonly defaultShippingRates: ShippingRates;
  /** Where the owner's notices go; without an address, none is sent. */
  readonly ownerNotificationEmail: string | undefined;
};

/** The settings of a store whose owner has not saved any. */
export function initialStoreSettings(shippingRates: ShippingRates): StoreSettings {
  return {
    shippingRates,
    contactEmail: undefined,
    ownerNoticeLocale: 'ja',
    tokushoho: Object.fromEntries(TOKUSHOHO_FIELDS.map((field) => [field, ''])) as TokushohoInfo,
    version: 0,
  };
}

/**
 * The rates as customers meet them. When shipping costs nothing it is free
 * from the first yen, whatever threshold the settings have, so nothing in the
 * store asks customers to buy more for it.
 */
export function effectiveShippingRates(rates: ShippingRates): ShippingRates {
  return rates.fee.yen === 0 ? { fee: rates.fee, freeShippingThreshold: yen(0) } : rates;
}

/** An item of the tokushoho notice the owner supplies: one written for it, or the contact email. */
export type OwnerSuppliedItem = TokushohoField | 'contactEmail';

/** What the tokushoho notice still lacks: the items the owner has not supplied. */
export function missingFromTokushoho(settings: StoreSettings): OwnerSuppliedItem[] {
  return [
    ...TOKUSHOHO_FIELDS.filter((field) => settings.tokushoho[field] === ''),
    ...(settings.contactEmail ? [] : (['contactEmail'] as const)),
  ];
}
