import type { Locale } from '../../shared-kernel/locale';
import { currentSettings, type StoreSettingsDeps } from './current-settings';

/** Where the owner's notices (such as new orders) go, and their locale. Without an address, none is sent. */
export type OwnerNotifications = { readonly email: string | undefined; readonly locale: Locale };

export type GetOwnerNotifications = () => Promise<OwnerNotifications>;

/** Query, for other contexts: the deployment sets the notices' address, the store settings their locale. */
export function getOwnerNotifications(deps: StoreSettingsDeps): GetOwnerNotifications {
  return async () => ({
    email: deps.storeConfig.ownerNotificationEmail,
    locale: (await currentSettings(deps)).ownerNoticeLocale,
  });
}
