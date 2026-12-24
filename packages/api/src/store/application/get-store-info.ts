import { effectiveShippingRates } from '../domain/store-settings';
import { currentSettings, type StoreSettingsDeps } from './current-settings';

/** What every store page shows of the store settings. */
export type StoreInfo = {
  shippingFeeYen: number;
  /** 0: shipping is always free. */
  freeShippingThresholdYen: number;
  contactEmail: string | null;
};

export type GetStoreInfo = () => Promise<StoreInfo>;

/** Query: the shipping rates and the contact email, as the store's pages show them. */
export function getStoreInfo(deps: StoreSettingsDeps): GetStoreInfo {
  return async () => {
    const settings = await currentSettings(deps);
    const rates = effectiveShippingRates(settings.shippingRates);
    return {
      shippingFeeYen: rates.fee.yen,
      freeShippingThresholdYen: rates.freeShippingThreshold.yen,
      contactEmail: settings.contactEmail ?? null,
    };
  };
}
