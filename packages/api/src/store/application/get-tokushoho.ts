import { formatYen } from '../../shared-kernel/money';
import { effectiveShippingRates, type ShippingRates, type OwnerSuppliedItem } from '../domain/store-settings';
import { currentSettings, type StoreSettingsDeps } from './current-settings';

/** An item of the notice: what it is, its heading, and its text. */
export type TokushohoItem = { item: NoticeItem; heading: string; text: string };

/** The items the owner supplies, and those the site states by itself, so they always match what it does. */
type NoticeItem = OwnerSuppliedItem | 'price' | 'shipping';

/**
 * Each item's heading, in the notice's order. The notice is in Japanese in
 * every locale. A Record, so type checking fails if it leaves out an item.
 */
const HEADINGS: Record<NoticeItem, string> = {
  sellerName: '販売業者',
  representative: '運営統括責任者',
  address: '所在地',
  phone: '電話番号',
  contactEmail: 'メールアドレス',
  price: '販売価格',
  shipping: '送料',
  extraCharges: '商品代金以外の必要料金',
  paymentMethods: '支払方法',
  paymentTiming: '支払時期',
  deliveryTiming: '引渡時期',
  returns: '返品・交換・キャンセル',
};

const NOTICE_ITEMS = Object.keys(HEADINGS) as NoticeItem[];

export type GetTokushoho = () => Promise<{ items: TokushohoItem[] }>;

/**
 * Query: the tokushoho notice (特定商取引法に基づく表記), from the store
 * settings, always in Japanese. An item the owner has not written is left out.
 */
export function getTokushoho(deps: StoreSettingsDeps): GetTokushoho {
  return async () => {
    const settings = await currentSettings(deps);
    const texts: Record<NoticeItem, string> = {
      ...settings.tokushoho,
      contactEmail: settings.contactEmail ?? '',
      price: '各商品ページに税込価格で表示',
      shipping: shippingText(effectiveShippingRates(settings.shippingRates)),
    };
    return {
      items: NOTICE_ITEMS.map((item) => ({ item, heading: HEADINGS[item], text: texts[item] })).filter(({ text }) => text !== ''),
    };
  };
}

/** What shipping costs, by the same rates the cart and checkout charge. */
function shippingText({ fee, freeShippingThreshold }: ShippingRates): string {
  if (freeShippingThreshold.yen === 0) return '日本国内送料無料';
  return `日本国内一律 ${formatYen(fee)}（税込）。${formatYen(freeShippingThreshold)}（税込）以上のご購入で送料無料`;
}
