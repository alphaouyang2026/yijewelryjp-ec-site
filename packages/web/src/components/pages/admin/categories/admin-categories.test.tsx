import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test } from 'vitest';
import type { AdminCategoryList } from '../../../../api';
import { mockApi, ownerSession } from '../../../../test/api-mocks';
import { renderRoute } from '../../../../test/render';
import { server } from '../../../../test/server';

const categories: AdminCategoryList = {
  categories: [
    { slug: 'rings', displayName: 'リング', name: { ja: 'リング', en: 'Rings' }, version: 2 },
    { slug: 'necklaces', displayName: 'ネックレス', name: { ja: 'ネックレス' }, version: 1 },
    { slug: 'earrings', displayName: 'ピアス', name: { ja: 'ピアス' }, version: 5 },
  ],
};

/** The category names in the order the page lists them. */
async function listedNames() {
  const list = await screen.findByRole('list', { name: '並び順' });
  return within(list)
    .getAllByRole('listitem')
    .map((item) => within(item).getByRole('heading').textContent);
}

test('the categories page lists the categories in the owner’s order', async () => {
  server.use(mockApi.adminSession(ownerSession), mockApi.adminCategories(categories));

  renderRoute('/admin/categories');

  expect(await screen.findByRole('heading', { level: 1, name: 'カテゴリー' })).toBeInTheDocument();
  expect(await listedNames()).toEqual(['リング', 'ネックレス', 'ピアス']);
  expect(screen.getByRole('button', { name: 'リング を上へ' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'ピアス を下へ' })).toBeDisabled();
});

test('moving a category sends the whole new order with the versions the owner saw, then shows it', async () => {
  let current = categories;
  const requests: Request[] = [];
  const reordered: AdminCategoryList = {
    categories: [categories.categories[1]!, categories.categories[0]!, categories.categories[2]!].map((category) => ({
      ...category,
      version: category.version + 1,
    })),
  };
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(() => current),
    mockApi.adminReorderCategories({ status: 200, body: reordered }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/categories');
  await screen.findByRole('list', { name: '並び順' });

  current = reordered;
  await user.click(screen.getByRole('button', { name: 'ネックレス を上へ' }));

  expect(await screen.findByRole('status')).toHaveTextContent('並び順を保存しました。');
  await waitFor(async () => expect(await listedNames()).toEqual(['ネックレス', 'リング', 'ピアス']));
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(new URL(requests[0]?.url ?? '').searchParams.get('locale')).toBe('ja');
  expect(await requests[0]?.json()).toEqual({
    categories: [
      { slug: 'necklaces', version: 1 },
      { slug: 'rings', version: 2 },
      { slug: 'earrings', version: 5 },
    ],
  });
});

test('an order made from outdated categories is refused, and the owner can load the latest', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminReorderCategories({ status: 409, body: { error: 'stale_version' } }),
  );
  const user = userEvent.setup();
  renderRoute('/en/admin/categories');

  await user.click(await screen.findByRole('button', { name: 'Move ピアス up' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('The categories were changed elsewhere.');
  await user.click(within(alert).getByRole('button', { name: 'Load the latest version' }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});

test('renaming a category sends its names in each locale with its version', async () => {
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminRenameCategory(
      { status: 200, body: { slug: 'rings', name: { ja: '指輪', en: 'Rings' }, version: 3 } },
      requests,
    ),
  );
  const user = userEvent.setup();
  renderRoute('/admin/categories');
  const names = await screen.findByRole('group', { name: 'リング の名前' });
  const ja = within(names).getByRole('textbox', { name: '日本語（必須）' });
  expect(within(names).getByRole('textbox', { name: 'English' })).toHaveValue('Rings');

  await user.clear(ja);
  await user.type(ja, '指輪');
  const rings = within(screen.getByRole('list', { name: '並び順' })).getAllByRole('listitem')[0]!;
  await user.click(within(rings).getByRole('button', { name: '保存する' }));

  expect(await screen.findByRole('status')).toHaveTextContent('保存しました。');
  expect(new URL(requests[0]?.url ?? '').pathname).toBe('/api/admin/categories/rings');
  expect(await requests[0]?.json()).toEqual({ name: { ja: '指輪', zh: '', en: 'Rings' }, version: 2 });
});

test('the new-category form sends the slug and names, and shows the API’s errors next to each field', async () => {
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminCreateCategory(
      {
        status: 400,
        body: {
          error: 'invalid_input',
          fields: [
            { path: 'slug', code: 'slug_taken' },
            { path: 'name.ja', code: 'required' },
          ],
        },
      },
      requests,
    ),
  );
  const user = userEvent.setup();
  renderRoute('/zh/admin/categories');
  const form = await screen.findByRole('region', { name: '添加类别' });

  await user.type(within(form).getByRole('textbox', { name: 'Slug（URL）' }), 'rings');
  await user.type(within(form).getByRole('textbox', { name: '中文' }), '戒指');
  await user.click(within(form).getByRole('button', { name: '添加' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('请检查输入内容。');
  expect(within(form).getByRole('textbox', { name: 'Slug（URL）' })).toHaveAccessibleDescription(
    expect.stringContaining('此 Slug 已被使用。'),
  );
  expect(within(form).getByRole('textbox', { name: '日本語（必填）' })).toHaveAccessibleDescription('请填写。');
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(await requests[0]?.json()).toEqual({ slug: 'rings', name: { ja: '', zh: '戒指', en: '' } });
});

test('moving a category keeps the unsaved names typed into the others', async () => {
  let current = categories;
  const reordered: AdminCategoryList = {
    categories: [categories.categories[1]!, categories.categories[0]!, categories.categories[2]!].map((category) => ({
      ...category,
      version: category.version + 1,
    })),
  };
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(() => current),
    mockApi.adminReorderCategories({ status: 200, body: reordered }),
  );
  const user = userEvent.setup();
  renderRoute('/admin/categories');
  const ringsJa = () =>
    within(screen.getByRole('group', { name: 'リング の名前' })).getByRole('textbox', { name: '日本語（必須）' });
  await screen.findByRole('list', { name: '並び順' });
  await user.clear(ringsJa());
  await user.type(ringsJa(), '指輪');

  current = reordered;
  await user.click(screen.getByRole('button', { name: 'ネックレス を上へ' }));

  expect(await screen.findByRole('status')).toHaveTextContent('並び順を保存しました。');
  await waitFor(async () => expect(await listedNames()).toEqual(['ネックレス', 'リング', 'ピアス']));
  expect(ringsJa()).toHaveValue('指輪');
});

/** The list without the category `slug`. */
function without(slug: string): AdminCategoryList {
  return { categories: categories.categories.filter((category) => category.slug !== slug) };
}

test('deleting asks once more first, and nothing is sent until the owner confirms', async () => {
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminDeleteCategory({ status: 200, body: { slug: 'rings' } }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/categories');

  await user.click(await screen.findByRole('button', { name: 'リング を削除…' }));

  expect(screen.getByText('削除は取り消せません。このカテゴリーを削除しますか？')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '削除する' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'やめる' }));
  expect(screen.queryByRole('button', { name: '削除する' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'リング を削除…' })).toBeInTheDocument();
  expect(requests).toEqual([]);
});

test('a confirmed deletion is sent once with the version, and the category leaves the list', async () => {
  let current = categories;
  const requests: Request[] = [];
  let answer = () => {};
  const until = new Promise<void>((resolve) => {
    answer = resolve;
  });
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(() => current),
    mockApi.adminDeleteCategory({ status: 200, body: { slug: 'rings' } }, requests, until),
  );
  const user = userEvent.setup();
  renderRoute('/admin/categories');
  const earringsJa = () =>
    within(screen.getByRole('group', { name: 'ピアス の名前' })).getByRole('textbox', { name: '日本語（必須）' });
  await screen.findByRole('list', { name: '並び順' });
  await user.clear(earringsJa());
  await user.type(earringsJa(), 'イヤリング');

  await user.click(screen.getByRole('button', { name: 'リング を削除…' }));
  current = without('rings');
  await user.click(screen.getByRole('button', { name: '削除する' }));

  expect(screen.getByRole('button', { name: 'リング を削除…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'ネックレス を削除…' })).toBeDisabled();
  answer();
  expect(await screen.findByRole('status')).toHaveTextContent('カテゴリーを削除しました。');
  await waitFor(async () => expect(await listedNames()).toEqual(['ネックレス', 'ピアス']));
  expect(earringsJa()).toHaveValue('イヤリング');
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]?.url ?? '').pathname).toBe('/api/admin/categories/rings');
  expect(new URL(requests[0]?.url ?? '').searchParams.get('version')).toBe('2');
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
});

/** Deletes the first category on the Japanese page. */
async function deleteRings() {
  const user = userEvent.setup();
  renderRoute('/admin/categories');
  await user.click(await screen.findByRole('button', { name: 'リング を削除…' }));
  await user.click(screen.getByRole('button', { name: '削除する' }));
  return user;
}

test('a category with products is not deleted: the page says why and what to do', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminDeleteCategory({ status: 409, body: { error: 'category_in_use' } }),
  );

  await deleteRings();

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('このカテゴリーには商品があるため、削除できません');
  expect(alert).toHaveTextContent('商品の編集で別のカテゴリーか「なし」に変えて');
  expect(within(alert).queryByRole('button', { name: '最新の内容を読み込む' })).not.toBeInTheDocument();
  expect(await listedNames()).toEqual(['リング', 'ネックレス', 'ピアス']);
});

test.each([
  { status: 409, body: { error: 'stale_version' } },
  { status: 404, body: { error: 'not_found' } },
] as const)('a deletion answered $status says the categories changed, and loads the latest', async (reply) => {
  let current = categories;
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(() => current),
    mockApi.adminDeleteCategory(reply),
  );

  const user = await deleteRings();

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('カテゴリーはほかの画面で変更されました。');
  current = without('rings');
  await user.click(within(alert).getByRole('button', { name: '最新の内容を読み込む' }));
  await waitFor(async () => expect(await listedNames()).toEqual(['ネックレス', 'ピアス']));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a deletion that fails says so, and the category stays', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminDeleteCategory({ status: 500, body: { error: 'internal' } }),
  );

  await deleteRings();

  expect(await screen.findByRole('alert')).toHaveTextContent('保存できませんでした。');
  expect(await listedNames()).toEqual(['リング', 'ネックレス', 'ピアス']);
});

test.each([
  {
    path: '/admin/categories',
    start: 'リング を削除…',
    confirm: '削除は取り消せません。このカテゴリーを削除しますか？',
    remove: '削除する',
    keep: 'やめる',
    done: 'カテゴリーを削除しました。',
    inUse: 'このカテゴリーには商品があるため、削除できません',
  },
  {
    path: '/zh/admin/categories',
    start: '删除 リング…',
    confirm: '删除后无法撤回。确定要删除此类别吗？',
    remove: '删除',
    keep: '不删除',
    done: '已删除类别。',
    inUse: '此类别中还有商品（包括草稿和归档），不能删除。',
  },
  {
    path: '/en/admin/categories',
    start: 'Delete リング…',
    confirm: 'Deleting cannot be undone. Delete this category?',
    remove: 'Delete',
    keep: 'Keep the category',
    done: 'Category deleted.',
    inUse: 'This category still has products (including drafts and archived ones)',
  },
])('deleting is worded in the page’s locale ($path)', async ({ path, start, confirm, remove, keep, done, inUse }) => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminCategories(categories),
    mockApi.adminDeleteCategory({ status: 409, body: { error: 'category_in_use' } }),
  );
  const user = userEvent.setup();
  renderRoute(path);
  async function confirmDeletion() {
    await user.click(await screen.findByRole('button', { name: start }));
    expect(screen.getByText(confirm)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: keep })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: remove }));
  }

  await confirmDeletion();
  expect(await screen.findByRole('alert')).toHaveTextContent(inUse);

  server.use(mockApi.adminDeleteCategory({ status: 200, body: { slug: 'rings' } }));
  await confirmDeletion();
  expect(await screen.findByRole('status')).toHaveTextContent(done);
});
