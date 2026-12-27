import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** What the owner does in the admin, in Japanese, as steps most tests go through. */
export class Owner {
  constructor(readonly page: Page) {}

  async signIn() {
    await this.page.goto('/admin');
    await expect(this.page.getByRole('button', { name: 'ログアウト' })).toBeVisible();
  }

  async openSection(section: '商品' | 'カテゴリー' | '注文' | 'ショップ設定') {
    await this.page.getByRole('navigation', { name: '管理メニュー' }).getByRole('link', { name: section }).click();
  }

  /** Opens an order from the order list. */
  async openOrder(orderNumber: string) {
    await this.page.goto('/admin/orders');
    await this.page.getByRole('link', { name: orderNumber }).click();
    await expect(this.page.getByRole('heading', { name: `注文 ${orderNumber}` })).toBeVisible();
  }

  /** Cancels the order that is open, refunding it. */
  async cancelOpenOrder() {
    await this.page.getByRole('button', { name: 'キャンセルして返金…' }).click();
    await this.page.getByRole('button', { name: 'キャンセルして返金する' }).click();
  }

  /** Checks what the page says of the change just made. */
  async expectDone(message: string) {
    await expect(this.page.getByRole('status').filter({ hasText: message })).toBeVisible();
  }

  /** The product's row in the product list, which this opens. */
  async productRow(name: string) {
    await this.page.goto('/admin/products');
    const row = this.page.getByRole('row').filter({ hasText: name });
    await expect(row).toBeVisible();
    return row;
  }
}
