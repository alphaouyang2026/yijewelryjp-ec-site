import { yen, type Money } from '../../shared-kernel/money';
import { DEFAULT_SHIPPING_RATES, type ShippingRates, type StoreConfig } from '../domain/store-settings';

type Env = Readonly<Record<string, string | undefined>>;

/**
 * What the environment configures for the store: the shipping rates until the
 * owner saves the store settings, and OWNER_NOTIFICATION_EMAIL, where the
 * owner's notices go, if anywhere.
 */
export function storeConfigFromEnv(env: Env): StoreConfig {
  return {
    defaultShippingRates: shippingRatesFromEnv(env),
    ownerNotificationEmail: env.OWNER_NOTIFICATION_EMAIL || undefined,
  };
}

/**
 * The shipping rates the environment configures: SHIPPING_FEE_YEN and
 * FREE_SHIPPING_THRESHOLD_YEN, each a whole number of yen, with the default
 * for one that is not set. Throws on a value that is not a whole number of yen.
 */
function shippingRatesFromEnv(env: Env): ShippingRates {
  return {
    fee: yenFromEnv(env, 'SHIPPING_FEE_YEN') ?? DEFAULT_SHIPPING_RATES.fee,
    freeShippingThreshold:
      yenFromEnv(env, 'FREE_SHIPPING_THRESHOLD_YEN') ?? DEFAULT_SHIPPING_RATES.freeShippingThreshold,
  };
}

function yenFromEnv(env: Env, name: string): Money | undefined {
  const value = env[name]?.trim();
  if (!value) return undefined;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${name} must be a whole number of yen, got ${value}`);
  }
  return yen(Number(value));
}
