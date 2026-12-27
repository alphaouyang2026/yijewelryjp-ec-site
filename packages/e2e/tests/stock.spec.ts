import { valueOf } from '../support/details';
import { expect, test } from '../support/test';

// Most of what the shop sells is one of a kind: it must never sell a piece twice.
test.beforeEach(({ shop }) =>
  shop.seed.products([{ slug: 'one-off', name: { ja: '一点物のリング' }, variants: [{ label: { ja: '9号' }, onHandStock: 1 }] }]),
);

test('the last piece: while one customer pays for it, another cannot buy it', async ({ customer, otherCustomer }) => {
  await customer.addToCart('one-off');
  await otherCustomer.addToCart('one-off');
  await otherCustomer.page.goto('/cart');

  await customer.checkOut();
  // The other customer's cart was fine when it was shown.
  await otherCustomer.page.getByRole('button', { name: 'レジに進む' }).click();
  await expect(otherCustomer.page.getByRole('alert')).toContainText('ご購入いただけない商品があります：一点物のリング（9号）');
  await expect(otherCustomer.page.getByText('売り切れのため、ご購入いただけません。')).toBeVisible();
  await expect(otherCustomer.page.getByRole('button', { name: 'レジに進む' })).toBeDisabled();

  await customer.pay();
  await expect(valueOf(customer.page, 'ご注文状況')).toHaveText('お支払い済み');
  await otherCustomer.page.goto('/products/one-off');
  await expect(otherCustomer.page.getByText('SOLD OUT')).toBeVisible();
  await expect(otherCustomer.page.getByRole('button', { name: 'カートに入れる' })).toBeDisabled();
});

test('two customers check out the last piece at the same moment: only one gets to pay', async ({ shop, customer, otherCustomer }) => {
  const customers = [customer, otherCustomer];
  for (const { page } of customers) {
    await page.goto('/products/one-off');
    await page.getByRole('button', { name: 'カートに入れる' }).click();
    await page.getByRole('status').getByRole('link', { name: 'カートを見る' }).click();
  }

  await Promise.all(customers.map(({ page }) => page.getByRole('button', { name: 'レジに進む' }).click()));

  await Promise.all(
    customers.map(({ page }) =>
      expect(page.getByRole('button', { name: 'Pay' }).or(page.getByRole('alert'))).toBeVisible(),
    ),
  );
  const paying = customers.filter(({ page }) => page.url().startsWith(shop.stripe.url));
  expect(paying).toHaveLength(1);
});

test('leaving the payment page keeps the cart, and lets others buy the piece at once', async ({ shop, customer, otherCustomer }) => {
  await customer.addToCart('one-off');
  await customer.checkOut();
  await customer.page.getByRole('link', { name: 'Back' }).click();

  await expect(customer.page).toHaveURL(`${shop.url}/cart`);
  await expect(customer.page.getByRole('list', { name: 'カート内の商品' })).toContainText('一点物のリング');
  await expect(customer.page.getByRole('button', { name: 'レジに進む' })).toBeEnabled();

  await otherCustomer.buy('one-off');
});

test('a payment page left open expires, and the piece is on sale again', async ({ shop, customer, otherCustomer }) => {
  await customer.addToCart('one-off');
  await customer.checkOut();

  await shop.stripe.expire(await customer.orderBeingPaid());

  await otherCustomer.buy('one-off');
});
