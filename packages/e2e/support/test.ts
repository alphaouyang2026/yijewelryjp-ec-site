import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { Customer } from './customer';
import { Owner } from './owner';
import { openShop, type Shop } from './shop';

export { expect };

type Fixtures = {
  /** The API errors the test provokes, by the event logged: any other fails the test. */
  expectedErrors: string[];
  /** The test's own shop, with nothing in it. */
  shop: Shop;
  /** Opens a new browser (its own cookies and cache) at the shop. */
  newPage: () => Promise<Page>;
  /** A customer, in a browser of their own. */
  customer: Customer;
  /** Another customer, in another browser. */
  otherCustomer: Customer;
  /** The owner, signed in to the admin in a browser of their own. */
  owner: Owner;
};

/**
 * Playwright's `test`, with a shop of its own for each test and the people who
 * use it. A test also fails if a page threw an error, asked another site for
 * something, or the API logged an error the test does not expect.
 */
export const test = base.extend<Fixtures>({
  expectedErrors: [[], { option: true }],

  shop: async ({ expectedErrors }, use) => {
    const shop = await openShop();
    try {
      await use(shop);
      expect(
        shop.errors().filter(({ event }) => !expectedErrors.includes(event)),
        'errors the API logged',
      ).toEqual([]);
    } finally {
      await shop.close();
    }
  },

  newPage: async ({ browser, shop }, use) => {
    const problems: string[] = [];
    const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL: shop.url });
      contexts.push(context);
      // Tests need no network: the pages show in the machine's own fonts.
      // (Routing also turns the browser's HTTP cache off, so pages show changes at once, not after a minute.)
      await context.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (route) => {
        const url = route.request().url();
        if (url.startsWith('https://fonts.googleapis.com/')) return route.fulfill({ contentType: 'text/css', body: '' });
        problems.push(`Asked for ${url}`);
        return route.abort();
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => problems.push(`${page.url()} threw ${error.stack ?? error.message}`));
      return page;
    });
    for (const context of contexts) await context.close();
    expect(problems, 'problems on the pages').toEqual([]);
  },

  customer: async ({ newPage, shop }, use) => use(new Customer(await newPage(), shop)),
  otherCustomer: async ({ newPage, shop }, use) => use(new Customer(await newPage(), shop)),
  owner: async ({ newPage }, use) => {
    const owner = new Owner(await newPage());
    await owner.signIn();
    await use(owner);
  },
});
