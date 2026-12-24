/** An amount of Japanese yen. The site sells only in yen, which has no minor unit, so it is a whole number. */
export type Money = { readonly yen: number };

/** The most Stripe charges in one payment in yen, so the most any amount the owner enters can be. */
export const MAX_PAYMENT_YEN = 99_999_999;

export function yen(amount: number): Money {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`Money is a whole number of yen, got ${amount}`);
  return { yen: amount };
}

/** An amount as the store shows it in every locale: ¥ and the yen with thousands separators. */
export function formatYen(amount: Money): string {
  return `¥${amount.yen.toLocaleString('ja-JP')}`;
}
