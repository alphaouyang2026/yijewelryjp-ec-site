import { effectiveShippingRates, type ShippingRates } from '../domain/store-settings';
import { currentSettings, type StoreSettingsDeps } from './current-settings';

export type { ShippingRates };

export type GetShippingRates = () => Promise<ShippingRates>;

/** Query, for other contexts: the shipping fee and the free shipping threshold in the store settings. */
export function getShippingRates(deps: StoreSettingsDeps): GetShippingRates {
  return async () => effectiveShippingRates((await currentSettings(deps)).shippingRates);
}
