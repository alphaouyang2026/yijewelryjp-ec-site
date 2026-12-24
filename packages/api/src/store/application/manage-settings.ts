import type { Locale } from '../../shared-kernel/locale';
import { yen } from '../../shared-kernel/money';
import {
  MAX_SETTING_YEN,
  missingFromTokushoho,
  TOKUSHOHO_FIELDS,
  type OwnerSuppliedItem,
  type StoreSettings,
  type TokushohoField,
  type TokushohoInfo,
} from '../domain/store-settings';
import { currentSettings, type StoreSettingsDeps } from './current-settings';

export { MAX_SETTING_YEN, TOKUSHOHO_FIELDS, type TokushohoField };

/** What the owner edits: the whole of the store settings. */
export type StoreSettingsInput = {
  shippingFeeYen: number;
  freeShippingThresholdYen: number;
  /** '' for none. */
  contactEmail: string;
  ownerNoticeLocale: Locale;
  tokushoho: TokushohoInfo;
};

/** The store settings as the admin edits them. */
export type AdminStoreSettings = StoreSettingsInput & {
  /** What the tokushoho notice still lacks. */
  missingFromTokushoho: OwnerSuppliedItem[];
  version: number;
};

function adminSettings(settings: StoreSettings): AdminStoreSettings {
  return {
    shippingFeeYen: settings.shippingRates.fee.yen,
    freeShippingThresholdYen: settings.shippingRates.freeShippingThreshold.yen,
    contactEmail: settings.contactEmail ?? '',
    ownerNoticeLocale: settings.ownerNoticeLocale,
    tokushoho: settings.tokushoho,
    missingFromTokushoho: missingFromTokushoho(settings),
    version: settings.version,
  };
}

export type GetAdminSettings = () => Promise<AdminStoreSettings>;

/** Use case: the owner opens the store settings: as last saved, or the initial ones (at version 0). */
export function getAdminSettings(deps: StoreSettingsDeps): GetAdminSettings {
  return async () => adminSettings(await currentSettings(deps));
}

export type EditSettings = (
  command: StoreSettingsInput & { version: number },
) => Promise<{ outcome: 'changed'; changed: AdminStoreSettings } | { outcome: 'stale' }>;

/** Use case: the owner saves the store settings, all together, as of the version they saw. */
export function editSettings(deps: StoreSettingsDeps): EditSettings {
  return async ({ version, ...input }) => {
    const saved = await deps.storeSettings.save({
      shippingRates: { fee: yen(input.shippingFeeYen), freeShippingThreshold: yen(input.freeShippingThresholdYen) },
      contactEmail: input.contactEmail || undefined,
      ownerNoticeLocale: input.ownerNoticeLocale,
      tokushoho: input.tokushoho,
      version,
    });
    return saved === 'stale' ? { outcome: 'stale' } : { outcome: 'changed', changed: adminSettings(saved) };
  };
}
