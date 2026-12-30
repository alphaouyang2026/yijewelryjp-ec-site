import type { StoreInfo } from '../../api';
import { formatYen } from '../../i18n/format';
import type { Messages } from '../../i18n/messages/ja';

/** What shipping costs, by the store settings; without an amount when they are not known. */
export function shippingText(text: Messages['home'], store: StoreInfo | null): string {
  if (!store) return text.shippingUnknown;
  if (store.freeShippingThresholdYen === 0) return text.shippingAlwaysFree;
  return text.shippingText(formatYen(store.shippingFeeYen), formatYen(store.freeShippingThresholdYen));
}
