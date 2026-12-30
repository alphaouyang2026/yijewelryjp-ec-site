import { TransactionCanceledException, TransactionConflictException } from '@aws-sdk/client-dynamodb';
import { assert, beforeAll, describe, expect, test } from 'vitest';
import { useTestApi } from './support/test-api';

// DynamoDB refuses a write to an item another transaction is writing at that
// moment (say, a product being put into the category the owner is renaming).
// DynamoDB Local cannot be made to do so on demand, so the client throws what
// the service would.

/** What a single write (PutItem, UpdateItem) throws. */
const conflictingWrite = () =>
  new TransactionConflictException({
    message: 'Transaction is ongoing for the item.',
    $metadata: {},
  });

/** What a transaction throws, with a reason code for each of its writes. */
const cancelledTransaction = (...codes: string[]) =>
  new TransactionCanceledException({
    message: 'Transaction cancelled.',
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

describe('a write that meets another transaction on the same item', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'ring', position: 1, name: { ja: 'リング' } },
      { slug: 'necklace', position: 2, name: { ja: 'ネックレス' } },
    ]);
  });

  type Owner = Awaited<ReturnType<typeof api.owner>>;

  async function adminCategories(owner: Owner) {
    const res = await owner.client.api.admin.categories.$get({
      query: { locale: 'ja' },
    });
    assert(res.status === 200);
    return (await res.json()).categories;
  }

  const rename = (owner: Owner) =>
    owner.client.api.admin.categories[':slug'].$put(
      {
        param: { slug: 'ring' },
        json: { name: { ja: '指輪', zh: '', en: '' }, version: 1 },
      },
      { headers: owner.headers },
    );

  const reorder = (owner: Owner) =>
    owner.client.api.admin['category-order'].$put(
      {
        query: { locale: 'ja' },
        json: {
          categories: [
            { slug: 'necklace', version: 1 },
            { slug: 'ring', version: 1 },
          ],
        },
      },
      { headers: owner.headers },
    );

  test.each([
    { what: 'a rename (one write)', send: rename, error: conflictingWrite },
    {
      what: 'a new order (a transaction)',
      send: reorder,
      error: () => cancelledTransaction('None', 'TransactionConflict'),
    },
  ])('$what is refused as outdated, and nothing changes', async ({ send, error }) => {
    const owner = await api.owner();
    const before = await adminCategories(owner);
    api.failNextWrites(error());

    const res = await send(owner);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'stale_version' });
    expect(await adminCategories(owner)).toEqual(before);
  });

  test('a product edit is refused as outdated, and nothing changes', async () => {
    const owner = await api.owner();
    const form = {
      name: { ja: '指輪', zh: '', en: '' },
      description: { ja: '説明', zh: '', en: '' },
      categorySlug: null,
      featured: false,
      variants: [
        {
          sku: 'ring-1',
          label: { ja: '規格1', zh: '', en: '' },
          priceYen: 10_000,
          onHandStock: 5,
        },
      ],
      photos: [],
    };
    const created = await owner.client.api.admin.products.$post(
      { json: { slug: 'gold-ring', ...form } },
      { headers: owner.headers },
    );
    expect(created.status).toBe(201);
    api.failNextWrites(conflictingWrite());

    const res = await owner.client.api.admin.products[':slug'].$put(
      {
        param: { slug: 'gold-ring' },
        json: { ...form, featured: true, version: 1 },
      },
      { headers: owner.headers },
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'stale_version' });
    const stored = await owner.client.api.admin.products[':slug'].$get({
      param: { slug: 'gold-ring' },
    });
    assert(stored.status === 200);
    expect(await stored.json()).toMatchObject({ featured: false, version: 1 });
  });

  test.each([
    { codes: ['None', 'ValidationError'] },
    { codes: ['None', 'ProvisionedThroughputExceeded'] },
    { codes: ['TransactionConflict', 'ValidationError'] },
    { codes: ['ConditionalCheckFailed', 'ProvisionedThroughputExceeded'] },
  ])('a transaction cancelled for $codes is an error, not a conflict', async ({ codes }) => {
    const owner = await api.owner();
    api.failNextWrites(cancelledTransaction(...codes));

    const res = await reorder(owner);

    expect(res.status).toBe(500);
  });
});
