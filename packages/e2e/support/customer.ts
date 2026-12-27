import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { valueOf } from './details';
import type { Shop } from './shop';

/** What the customer enters on the payment page. */
export const HANAKO = {
  email: 'hanako@example.com',
  phone: '+819012345678',
  name: '山田 花子',
  postalCode: '150-0001',
  prefecture: '東京都',
  city: '渋谷区',
  address: '神宮前1-2-3',
};

/** What a customer does at the shop, in Japanese, as steps most tests go through. */
export class Customer {
  constructor(
    readonly page: Page,
    private readonly shop: Shop,
  ) {}

  /** Puts one of the product `slug` (in the size `size`, if given) into the cart from its page. */
  async addToCart(slug: string, { size }: { size?: string } = {}) {
    await this.page.goto(`/products/${slug}`);
    if (size) await this.page.getByText(size, { exact: true }).click();
    await this.page.getByRole('button', { name: 'カートに入れる' }).click();
    await expect(this.page.getByRole('status')).toContainText('カートに追加しました。');
  }

  /** Checks out the cart, up to the payment page. */
  async checkOut() {
    await this.page.goto('/cart');
    await this.page.getByRole('button', { name: 'レジに進む' }).click();
    await this.page.waitForURL(`${this.shop.stripe.url}/pay/**`);
  }

  /** Fills in the payment page and pays, back to the thank-you page. */
  async pay(details = HANAKO) {
    const { page } = this;
    await page.getByLabel('Email').fill(details.email);
    await page.getByLabel('Phone').fill(details.phone);
    await page.getByLabel('Name').fill(details.name);
    await page.getByLabel('Postal code').fill(details.postalCode);
    await page.getByLabel('Prefecture').fill(details.prefecture);
    await page.getByLabel('City').fill(details.city);
    await page.getByLabel('Address').fill(details.address);
    await page.getByRole('button', { name: 'Pay' }).click();
    await page.waitForURL(`${this.shop.url}/**/checkout/complete?**`);
  }

  /** The number of the order the URL names: the thank-you page's, or on the payment page's way back. */
  orderNumber(): string {
    const number = new URL(this.page.url()).searchParams.get('order');
    if (!number) throw new Error(`${this.page.url()} names no order`);
    return number;
  }

  /** The number of the order being paid, on the payment page. */
  async orderBeingPaid(): Promise<string> {
    const back = await this.page.getByRole('link', { name: 'Back' }).getAttribute('href');
    return new URL(back ?? '').searchParams.get('order') ?? '';
  }

  /** Buys one of the product `slug`, paid, and returns the order's number. */
  async buy(slug: string, options: { size?: string } = {}): Promise<string> {
    await this.addToCart(slug, options);
    await this.checkOut();
    await this.pay();
    await expect(valueOf(this.page, 'ご注文状況')).toHaveText('お支払い済み');
    return this.orderNumber();
  }

  /** Opens the order's page from the link in the last email the customer got. */
  async openOrderFromEmail() {
    const email = this.shop.mail(HANAKO.email).at(-1);
    const link = /https?:\/\/\S+\/orders\/\S+/.exec(email?.text ?? '')?.[0];
    if (!link) throw new Error('The customer has no email with a link to their order');
    await this.page.goto(link);
  }
}
