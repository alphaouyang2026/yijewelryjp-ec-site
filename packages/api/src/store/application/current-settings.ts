import {
  initialStoreSettings,
  type StoreConfig,
  type StoreSettings,
  type StoreSettingsRepository,
} from '../domain/store-settings';

export type StoreSettingsDeps = { storeSettings: StoreSettingsRepository; storeConfig: StoreConfig };

/** The store settings: as the owner last saved them, or the initial ones. */
export async function currentSettings({ storeSettings, storeConfig }: StoreSettingsDeps): Promise<StoreSettings> {
  return (await storeSettings.find()) ?? initialStoreSettings(storeConfig.defaultShippingRates);
}
