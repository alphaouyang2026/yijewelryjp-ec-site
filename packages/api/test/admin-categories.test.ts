import { assert, beforeAll, describe, expect, test } from 'vitest';
import { useTestApi } from './support/test-api';

type Owner = Awaited<ReturnType<ReturnType<typeof useTestApi>['owner']>>;

/** The categories the store's navigation lists, in order, named in `locale`. */
async function storeCategories(api: ReturnType<typeof useTestApi>, locale: 'ja' | 'en' = 'ja') {
  const res = await api.client().api.home.$get({ query: { locale } });
  assert(res.ok);
  return (await res.json()).categories;
}

function createCategory(owner: Owner, json: { slug: string; name: { ja: string; zh: string; en: string } }) {
  return owner.client.api.admin.categories.$post({ json }, { headers: owner.headers });
}

async function adminCategories(owner: Owner) {
  const res = await owner.client.api.admin.categories.$get({ query: { locale: 'en' } });
  assert(res.status === 200);
  return (await res.json()).categories;
}

describe('creating and renaming categories', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([{ slug: 'ring', position: 1, name: { ja: 'リング', en: 'Rings' } }]);
  });

  test('a new category comes after the others, in the admin and in the store', async () => {
    const owner = await api.owner();

    const res = await createCategory(owner, { slug: 'necklace', name: { ja: 'ネックレス', zh: '', en: 'Necklaces' } });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      slug: 'necklace',
      name: { ja: 'ネックレス', en: 'Necklaces' },
      version: 1,
    });
    expect(await adminCategories(owner)).toEqual([
      { slug: 'ring', displayName: 'Rings', name: { ja: 'リング', en: 'Rings' }, version: 1 },
      { slug: 'necklace', displayName: 'Necklaces', name: { ja: 'ネックレス', en: 'Necklaces' }, version: 1 },
    ]);
    expect(await storeCategories(api, 'en')).toEqual([
      { slug: 'ring', name: 'Rings' },
      { slug: 'necklace', name: 'Necklaces' },
    ]);
  });

  test('a category needs its Japanese name and a free slug of lowercase letters, digits and hyphens', async () => {
    const owner = await api.owner();

    const noJapanese = await createCategory(owner, { slug: 'bracelet', name: { ja: ' ', zh: '手链', en: '' } });
    const badSlug = await createCategory(owner, { slug: 'Bracelet', name: { ja: 'ブレスレット', zh: '', en: '' } });
    const taken = await createCategory(owner, { slug: 'ring', name: { ja: '指輪', zh: '', en: '' } });

    expect(noJapanese.status).toBe(400);
    expect(await noJapanese.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'name.ja', code: 'required' }] });
    expect(await badSlug.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'slug', code: 'invalid_slug' }] });
    expect(await taken.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'slug', code: 'slug_taken' }] });
    expect((await storeCategories(api)).map((category) => category.slug)).not.toContain('bracelet');
  });

  test('renaming a category shows in the store; its slug stays', async () => {
    const owner = await api.owner();
    await createCategory(owner, { slug: 'earring', name: { ja: 'ピアス', zh: '', en: '' } });

    const res = await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug: 'earring' }, json: { name: { ja: 'イヤリング', zh: '耳饰', en: 'Earrings' }, version: 1 } },
      { headers: owner.headers },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      slug: 'earring',
      name: { ja: 'イヤリング', zh: '耳饰', en: 'Earrings' },
      version: 2,
    });
    expect(await storeCategories(api, 'en')).toContainEqual({ slug: 'earring', name: 'Earrings' });
  });

  test('a rename needs the Japanese name, and is refused when made from an outdated version', async () => {
    const owner = await api.owner();
    await createCategory(owner, { slug: 'anklet', name: { ja: 'アンクレット', zh: '', en: '' } });
    const rename = (name: { ja: string; zh: string; en: string }, version: number) =>
      owner.client.api.admin.categories[':slug'].$put(
        { param: { slug: 'anklet' }, json: { name, version } },
        { headers: owner.headers },
      );

    const blank = await rename({ ja: '', zh: '', en: 'Anklets' }, 1);
    await rename({ ja: '足首飾り', zh: '', en: '' }, 1);
    const stale = await rename({ ja: 'アンクレット', zh: '', en: '' }, 1);

    expect(await blank.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'name.ja', code: 'required' }] });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: 'stale_version' });
    expect(await storeCategories(api)).toContainEqual({ slug: 'anklet', name: '足首飾り' });
  });

  test('a category that does not exist is not found', async () => {
    const owner = await api.owner();

    const res = await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug: 'brooch' }, json: { name: { ja: 'ブローチ', zh: '', en: '' }, version: 1 } },
      { headers: owner.headers },
    );

    expect(res.status).toBe(404);
  });

  test.each([
    { kind: 'with capitals', slug: 'Brooch' },
    { kind: 'of 2,000 characters', slug: 'x'.repeat(2_000) },
  ])('a slug that cannot be a category’s ($kind) is not found', async ({ slug }) => {
    const owner = await api.owner();

    const res = await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug }, json: { name: { ja: 'ブローチ', zh: '', en: '' }, version: 1 } },
      { headers: owner.headers },
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('ordering categories', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'ring', position: 1, name: { ja: 'リング' } },
      { slug: 'necklace', position: 2, name: { ja: 'ネックレス' } },
      { slug: 'earring', position: 3, name: { ja: 'ピアス' } },
    ]);
  });

  function reorder(owner: Owner, categories: { slug: string; version: number }[]) {
    return owner.client.api.admin['category-order'].$put(
      { query: { locale: 'ja' }, json: { categories } },
      { headers: owner.headers },
    );
  }

  test('the owner’s order is the order of the store’s navigation and category list', async () => {
    const owner = await api.owner();

    const res = await reorder(owner, [
      { slug: 'earring', version: 1 },
      { slug: 'ring', version: 1 },
      { slug: 'necklace', version: 1 },
    ]);

    expect(res.status).toBe(200);
    expect((await storeCategories(api)).map((category) => category.slug)).toEqual(['earring', 'ring', 'necklace']);
    const list = await api.client().api.products.$get({ query: { locale: 'ja' } });
    assert(list.ok);
    expect((await list.json()).categories.map((category) => category.slug)).toEqual(['earring', 'ring', 'necklace']);
    expect(await res.json()).toEqual({
      categories: [
        { slug: 'earring', displayName: 'ピアス', name: { ja: 'ピアス' }, version: 2 },
        { slug: 'ring', displayName: 'リング', name: { ja: 'リング' }, version: 2 },
        { slug: 'necklace', displayName: 'ネックレス', name: { ja: 'ネックレス' }, version: 2 },
      ],
    });
  });

  test('an order made from outdated categories is refused, and the order stays', async () => {
    const owner = await api.owner();
    const before = await adminCategories(owner);
    const current = before.map(({ slug, version }) => ({ slug, version }));

    const outdated = await reorder(owner, [{ ...current[2]!, version: 1 }, current[0]!, current[1]!]);
    const missingOne = await reorder(owner, [current[1]!, current[0]!]);

    expect(outdated.status).toBe(409);
    expect(await outdated.json()).toEqual({ error: 'stale_version' });
    expect(missingOne.status).toBe(409);
    expect(await adminCategories(owner)).toEqual(before);
  });

  test('a category may not appear twice in the order', async () => {
    const owner = await api.owner();
    const current = (await adminCategories(owner)).map(({ slug, version }) => ({ slug, version }));

    const res = await reorder(owner, [current[0]!, current[0]!, current[1]!, current[2]!]);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'categories', code: 'invalid' }] });
  });

  test('an order naming a category there is not is refused as outdated; one with no slug, as invalid', async () => {
    const owner = await api.owner();
    const before = await adminCategories(owner);
    const current = before.map(({ slug, version }) => ({ slug, version }));

    const unknown = await reorder(owner, [...current, { slug: 'brooch', version: 1 }]);
    const notASlug = await reorder(owner, [{ slug: 'Not A Slug', version: 1 }, ...current]);

    expect(unknown.status).toBe(409);
    expect(await unknown.json()).toEqual({ error: 'stale_version' });
    expect(notASlug.status).toBe(400);
    expect(await notASlug.json()).toEqual({
      error: 'invalid_input',
      fields: [{ path: 'categories.0.slug', code: 'invalid_slug' }],
    });
    expect(await adminCategories(owner)).toEqual(before);
  });

  test('an order of more categories than can be reordered at once is refused', async () => {
    const owner = await api.owner();
    const many = Array.from({ length: 101 }, (_, index) => ({ slug: `category-${index}`, version: 1 }));

    const res = await reorder(owner, many);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'categories', code: 'too_many' }] });
  });
});

describe('categories stored before categories had versions', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'ring', position: 1, name: { ja: 'リング' }, version: undefined },
      { slug: 'necklace', position: 2, name: { ja: 'ネックレス' }, version: undefined },
    ]);
  });

  test('read as version 0, and the owner can rename and reorder them from that version', async () => {
    const owner = await api.owner();
    expect((await adminCategories(owner)).map(({ slug, version }) => ({ slug, version }))).toEqual([
      { slug: 'ring', version: 0 },
      { slug: 'necklace', version: 0 },
    ]);

    const renamed = await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug: 'ring' }, json: { name: { ja: '指輪', zh: '', en: '' }, version: 0 } },
      { headers: owner.headers },
    );
    const reordered = await owner.client.api.admin['category-order'].$put(
      {
        query: { locale: 'ja' },
        json: {
          categories: [
            { slug: 'necklace', version: 0 },
            { slug: 'ring', version: 1 },
          ],
        },
      },
      { headers: owner.headers },
    );

    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ name: { ja: '指輪' }, version: 1 });
    expect(reordered.status).toBe(200);
    expect((await storeCategories(api)).map((category) => category.slug)).toEqual(['necklace', 'ring']);
  });
});

type Api = ReturnType<typeof useTestApi>;

function deleteCategory(owner: Owner, slug: string, version: string | number = 1) {
  return owner.client.api.admin.categories[':slug'].$delete(
    { param: { slug }, query: { version: String(version) } },
    { headers: owner.headers },
  );
}

/** What the admin's product form sends for a product in `categorySlug`; `slug` makes it unique. */
function productForm(slug: string, categorySlug: string | null) {
  return {
    name: { ja: slug, zh: '', en: '' },
    description: { ja: `${slug}の説明`, zh: '', en: '' },
    categorySlug,
    featured: false,
    variants: [{ sku: `${slug}-1`, label: { ja: '規格1', zh: '', en: '' }, priceYen: 10_000, onHandStock: 5 }],
    photos: [],
  };
}

function createProduct(owner: Owner, slug: string, categorySlug: string | null) {
  return owner.client.api.admin.products.$post(
    { json: { slug, ...productForm(slug, categorySlug) } },
    { headers: owner.headers },
  );
}

/** Saves the product at `version` in `categorySlug`. */
function moveProduct(owner: Owner, slug: string, categorySlug: string | null, version = 1) {
  return owner.client.api.admin.products[':slug'].$put(
    { param: { slug }, json: { ...productForm(slug, categorySlug), version } },
    { headers: owner.headers },
  );
}

async function adminProduct(owner: Owner, slug: string) {
  const res = await owner.client.api.admin.products[':slug'].$get({ param: { slug } });
  return res.status === 200 ? res.json() : undefined;
}

async function categorySlugs(owner: Owner) {
  return (await adminCategories(owner)).map((category) => category.slug);
}

function createPlainCategory(owner: Owner, slug: string) {
  return createCategory(owner, { slug, name: { ja: slug, zh: '', en: '' } });
}

/** The slugs the store's product list offers as categories. */
async function listCategorySlugs(api: Api) {
  const res = await api.client().api.products.$get({ query: { locale: 'ja' } });
  assert(res.ok);
  return (await res.json()).categories.map((category) => category.slug);
}

describe('deleting a category with no products', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'ring', position: 1, name: { ja: 'リング' } },
      { slug: 'necklace', position: 2, name: { ja: 'ネックレス' } },
      { slug: 'earring', position: 3, name: { ja: 'ピアス' } },
    ]);
  });

  test('takes it out of the admin, the store and its pages; the others keep their order', async () => {
    const owner = await api.owner();
    const paths = ['/categories/necklace', '/zh/categories/necklace', '/en/categories/necklace'];
    const statusesOf = () => Promise.all(paths.map(async (path) => (await api.page(path)).status));
    const sitemap = async () => (await api.page('/sitemap.xml')).text();
    expect(await statusesOf()).toEqual([200, 200, 200]);
    expect(await sitemap()).toContain('/categories/necklace');

    const res = await deleteCategory(owner, 'necklace');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ slug: 'necklace' });
    expect(await categorySlugs(owner)).toEqual(['ring', 'earring']);
    expect((await storeCategories(api)).map((category) => category.slug)).toEqual(['ring', 'earring']);
    expect(await listCategorySlugs(api)).toEqual(['ring', 'earring']);
    expect(await statusesOf()).toEqual([404, 404, 404]);
    const list = await api.client().api.products.$get({ query: { locale: 'ja', category: 'necklace' } });
    expect(list.status).toBe(404);
    expect(await sitemap()).not.toContain('/categories/necklace');
    expect(await sitemap()).toContain('/categories/ring');
  });
});

describe('deleting a category with products', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([{ slug: 'other', position: 1, name: { ja: 'その他' } }]);
  });

  test.each([
    { status: 'listed', moveTo: null },
    { status: 'draft', moveTo: 'other' },
    { status: 'archived', moveTo: null },
  ] as const)('is refused for one $status product, until it is moved out', async ({ status, moveTo }) => {
    const owner = await api.owner();
    const category = `of-${status}`;
    const slug = `${status}-ring`;
    await createPlainCategory(owner, category);
    await api.seed.catalog.products([{ slug, status, categorySlug: category }]);
    const before = await adminProduct(owner, slug);

    const refused = await deleteCategory(owner, category);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'category_in_use' });
    expect(await categorySlugs(owner)).toContain(category);
    expect(await adminProduct(owner, slug)).toEqual(before);

    expect((await moveProduct(owner, slug, moveTo)).status).toBe(200);
    expect((await deleteCategory(owner, category)).status).toBe(200);
    expect(await categorySlugs(owner)).not.toContain(category);
  });
});

describe('a deletion that cannot be made', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'ring', position: 1, name: { ja: 'リング' } },
      { slug: 'necklace', position: 2, name: { ja: 'ネックレス' } },
    ]);
  });

  test('of a category that does not exist, or was deleted already, is not found', async () => {
    const owner = await api.owner();
    await createPlainCategory(owner, 'brooch');

    const unknown = await deleteCategory(owner, 'anklet');
    const notASlug = await deleteCategory(owner, 'Ring');
    const first = await deleteCategory(owner, 'brooch');
    const again = await deleteCategory(owner, 'brooch');

    expect(first.status).toBe(200);
    for (const res of [unknown, notASlug, again]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
  });

  test.each(['', '-1', '1.5', 'one', ' 1'])('with the version %j is refused as invalid', async (version) => {
    const owner = await api.owner();

    const res = await deleteCategory(owner, 'ring', version);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'version', code: 'invalid' }] });
    expect(await categorySlugs(owner)).toContain('ring');
  });

  test('without a version is refused as invalid', async () => {
    const owner = await api.owner();

    const res = await owner.client.api.admin.categories[':slug'].$delete(
      // @ts-expect-error The client's types require the version; send what a broken form might.
      { param: { slug: 'ring' }, query: {} },
      { headers: owner.headers },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_input', fields: [{ path: 'version', code: 'invalid' }] });
    expect(await categorySlugs(owner)).toContain('ring');
  });

  test('from a version before a rename or a new order is refused as outdated', async () => {
    const owner = await api.owner();
    await createPlainCategory(owner, 'renamed');
    await createPlainCategory(owner, 'moved');
    await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug: 'renamed' }, json: { name: { ja: '改名', zh: '', en: '' }, version: 1 } },
      { headers: owner.headers },
    );
    const afterRename = await deleteCategory(owner, 'renamed', 1);
    const order = (await adminCategories(owner)).map(({ slug, version }) => ({ slug, version }));
    const reordered = await owner.client.api.admin['category-order'].$put(
      { query: { locale: 'ja' }, json: { categories: order.reverse() } },
      { headers: owner.headers },
    );
    const afterReorder = await deleteCategory(owner, 'moved', 1);

    expect(reordered.status).toBe(200);
    for (const res of [afterRename, afterReorder]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'stale_version' });
    }
    expect(await categorySlugs(owner)).toEqual(expect.arrayContaining(['renamed', 'moved']));
  });

  test('leaves an order or a rename made from before a deletion refused', async () => {
    const owner = await api.owner();
    await createPlainCategory(owner, 'gone');
    const seen = (await adminCategories(owner)).map(({ slug, version }) => ({ slug, version }));
    expect((await deleteCategory(owner, 'gone')).status).toBe(200);
    const before = await adminCategories(owner);

    const reorder = await owner.client.api.admin['category-order'].$put(
      { query: { locale: 'ja' }, json: { categories: [...seen].reverse() } },
      { headers: owner.headers },
    );
    const rename = await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug: 'gone' }, json: { name: { ja: '改名', zh: '', en: '' }, version: 1 } },
      { headers: owner.headers },
    );

    expect(reorder.status).toBe(409);
    expect(await reorder.json()).toEqual({ error: 'stale_version' });
    expect(rename.status).toBe(404);
    expect(await adminCategories(owner)).toEqual(before);
  });
});

describe('deleting a category stored before categories had versions', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([{ slug: 'ring', position: 1, name: { ja: 'リング' }, version: undefined }]);
  });

  test('is made from version 0', async () => {
    const owner = await api.owner();

    const res = await deleteCategory(owner, 'ring', 0);

    expect(res.status).toBe(200);
    expect(await categorySlugs(owner)).toEqual([]);
  });
});

describe('deleting a category while a product is put into it', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([{ slug: 'other', position: 1, name: { ja: 'その他' } }]);
  });

  test.each([
    {
      how: 'created in it',
      slug: 'created-ring',
      category: 'doomed-new',
      existing: false,
      put: (owner: Owner) => createProduct(owner, 'created-ring', 'doomed-new'),
    },
    {
      how: 'moved into it',
      slug: 'moved-ring',
      category: 'doomed-edit',
      existing: true,
      put: (owner: Owner) => moveProduct(owner, 'moved-ring', 'doomed-edit'),
    },
  ])('a product $how just before the removal keeps the category', async ({ slug, put, category, existing }) => {
    const owner = await api.owner();
    const other = await api.owner();
    await createPlainCategory(owner, category);
    if (existing) expect((await createProduct(owner, slug, 'other')).status).toBe(201);
    let putStatus = 0;
    api.failNextCommits(async () => {
      putStatus = (await put(other)).status;
    });

    const res = await deleteCategory(owner, category);

    expect(putStatus).toBe(existing ? 200 : 201);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'stale_version' });
    expect(await categorySlugs(owner)).toContain(category);
    expect(await adminProduct(owner, slug)).toMatchObject({ categorySlug: category });
  });

  test('a new product whose category is deleted just before it is saved is not created', async () => {
    const owner = await api.owner();
    const other = await api.owner();
    await createPlainCategory(owner, 'vanishing-new');
    let deleted = 0;
    api.failNextCommits(async () => {
      deleted = (await deleteCategory(other, 'vanishing-new')).status;
    });

    const res = await createProduct(owner, 'late-ring', 'vanishing-new');

    expect(deleted).toBe(200);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_input',
      fields: [{ path: 'categorySlug', code: 'unknown_category' }],
    });
    expect(await adminProduct(owner, 'late-ring')).toBeUndefined();
    expect(await categorySlugs(owner)).not.toContain('vanishing-new');
  });

  test('a product moved into a category deleted just before it is saved stays as it was', async () => {
    const owner = await api.owner();
    const other = await api.owner();
    await createPlainCategory(owner, 'vanishing-edit');
    await createProduct(owner, 'staying-ring', 'other');
    const before = await adminProduct(owner, 'staying-ring');
    let deleted = 0;
    api.failNextCommits(async () => {
      deleted = (await deleteCategory(other, 'vanishing-edit')).status;
    });

    const res = await moveProduct(owner, 'staying-ring', 'vanishing-edit');

    expect(deleted).toBe(200);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_input',
      fields: [{ path: 'categorySlug', code: 'unknown_category' }],
    });
    expect(await adminProduct(owner, 'staying-ring')).toEqual(before);
    expect(await categorySlugs(owner)).not.toContain('vanishing-edit');
  });
});

describe('a deleted category’s slug, and the version of a category with products', () => {
  const api = useTestApi();

  beforeAll(async () => {
    await api.seed.catalog.categories([
      { slug: 'ring', position: 1, name: { ja: 'リング' } },
      { slug: 'necklace', position: 2, name: { ja: 'ネックレス' } },
    ]);
  });

  test('a new category may take the slug: it comes last, with no products', async () => {
    const owner = await api.owner();
    await createProduct(owner, 'once-ring', 'ring');
    await moveProduct(owner, 'once-ring', null);
    expect((await deleteCategory(owner, 'ring')).status).toBe(200);

    const res = await createPlainCategory(owner, 'ring');

    expect(res.status).toBe(201);
    expect(await categorySlugs(owner)).toEqual(['necklace', 'ring']);
    const list = await api.client().api.products.$get({ query: { locale: 'ja', category: 'ring' } });
    assert(list.status === 200);
    expect((await list.json()).products).toEqual([]);
  });

  test('putting products into a category keeps its version, so a rename from before still saves', async () => {
    const owner = await api.owner();
    await createPlainCategory(owner, 'busy');

    expect((await createProduct(owner, 'first-ring', 'busy')).status).toBe(201);
    await createProduct(owner, 'second-ring', null);
    expect((await moveProduct(owner, 'second-ring', 'busy')).status).toBe(200);
    expect(await adminCategories(owner)).toContainEqual(expect.objectContaining({ slug: 'busy', version: 1 }));
    const renamed = await owner.client.api.admin.categories[':slug'].$put(
      { param: { slug: 'busy' }, json: { name: { ja: '人気', zh: '', en: '' }, version: 1 } },
      { headers: owner.headers },
    );

    expect(renamed.status).toBe(200);
  });
});
