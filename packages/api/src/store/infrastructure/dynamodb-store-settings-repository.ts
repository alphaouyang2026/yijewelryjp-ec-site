import type { Database } from '../../platform/dynamodb';
import type { Locale } from '../../shared-kernel/locale';
import { yen } from '../../shared-kernel/money';
import {
  initialStoreSettings,
  type StoreSettings,
  type StoreSettingsRepository,
  type TokushohoInfo,
} from '../domain/store-settings';
import { findStoreItem, putStoreItem } from './store-items';

const SETTINGS = 'SETTINGS';

type SettingsContent = {
  shippingFeeYen: number;
  freeShippingThresholdYen: number;
  contactEmail?: string;
  ownerNoticeLocale: Locale;
  tokushoho: Partial<TokushohoInfo>;
};

export function dynamoDbStoreSettingsRepository(db: Database): StoreSettingsRepository {
  return {
    async find() {
      const item = await findStoreItem<SettingsContent>(db, SETTINGS);
      return item && toSettings(item);
    },
    async save(settings) {
      const content: SettingsContent = {
        shippingFeeYen: settings.shippingRates.fee.yen,
        freeShippingThresholdYen: settings.shippingRates.freeShippingThreshold.yen,
        contactEmail: settings.contactEmail,
        ownerNoticeLocale: settings.ownerNoticeLocale,
        tokushoho: settings.tokushoho,
      };
      const version = await putStoreItem(db, SETTINGS, content, settings.version);
      return version === 'stale' ? 'stale' : { ...settings, version };
    },
  };
}

function toSettings(item: SettingsContent & { version: number }): StoreSettings {
  const shippingRates = { fee: yen(item.shippingFeeYen), freeShippingThreshold: yen(item.freeShippingThresholdYen) };
  return {
    shippingRates,
    contactEmail: item.contactEmail,
    ownerNoticeLocale: item.ownerNoticeLocale,
    // An item of the notice added after the settings were saved is not written yet.
    tokushoho: { ...initialStoreSettings(shippingRates).tokushoho, ...item.tokushoho },
    version: item.version,
  };
}
