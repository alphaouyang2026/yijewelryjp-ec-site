import type { Locator, Page } from '@playwright/test';

/** The value of `term` in a list of terms and values (`<dl>`), such as an order's status or a cart's total. */
export function valueOf(where: Page | Locator, term: string): Locator {
  const dt = where.getByText(term, { exact: true }).and(where.locator('dt'));
  return dt.locator('xpath=following-sibling::dd[1]');
}
