import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test } from 'vitest';
import type { AdminPolicyPage } from '../../../../api';
import { mockApi, ownerSession, storeSettings } from '../../../../test/api-mocks';
import { linkHrefs } from '../../../../test/queries';
import { renderRoute } from '../../../../test/render';
import { server } from '../../../../test/server';

test('the settings page shows the stored settings, what the notice lacks, and links to the policy pages', async () => {
  server.use(mockApi.adminSession(ownerSession), mockApi.adminSettings(storeSettings));

  renderRoute('/admin/settings');

  expect(await screen.findByRole('textbox', { name: '国内送料（税込・円）' })).toHaveValue('800');
  expect(screen.getByRole('combobox', { name: '通知メールの言語' })).toHaveValue('ja');
  expect(screen.getByRole('textbox', { name: '販売業者' })).toHaveValue('Y&I株式会社');
  expect(
    screen.getByText('特定商取引法に基づく表記に未入力の項目があります：返品・交換・キャンセル'),
  ).toBeInTheDocument();
  expect(linkHrefs(screen.getByRole('region', { name: 'ポリシーページ' }))).toEqual([
    '/admin/settings/policies/shipping-returns',
    '/admin/settings/policies/privacy',
    '/admin/settings/policies/terms',
  ]);
});

test('saving sends every setting with the version the owner saw, then shows what is stored', async () => {
  const requests: Request[] = [];
  const saved = {
    ...storeSettings,
    shippingFeeYen: 1000,
    ownerNoticeLocale: 'zh' as const,
    tokushoho: { ...storeSettings.tokushoho, returns: '7日以内' },
    missingFromTokushoho: [],
    version: 4,
  };
  let current = storeSettings;
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminSettings(() => current),
    mockApi.adminEditSettings({ status: 200, body: saved }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/settings');
  const fee = await screen.findByRole('textbox', { name: '国内送料（税込・円）' });

  await user.clear(fee);
  await user.type(fee, '1000');
  await user.selectOptions(screen.getByRole('combobox', { name: '通知メールの言語' }), '中文');
  await user.type(screen.getByRole('textbox', { name: '返品・交換・キャンセル' }), ' 7日以内');
  current = saved;
  await user.click(screen.getByRole('button', { name: '保存する' }));

  expect(await screen.findByRole('status')).toHaveTextContent('保存しました。');
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(await requests[0]?.json()).toEqual({
    shippingFeeYen: 1000,
    freeShippingThresholdYen: 20_000,
    contactEmail: 'contact@yijewelry.test',
    ownerNoticeLocale: 'zh',
    tokushoho: { ...storeSettings.tokushoho, returns: ' 7日以内' },
    version: 3,
  });
  // The form starts afresh from what is stored (trimmed), and nothing is missing any more.
  await waitFor(() => expect(screen.getByRole('textbox', { name: '返品・交換・キャンセル' })).toHaveValue('7日以内'));
  expect(screen.queryByText(/未入力の項目があります/)).not.toBeInTheDocument();
});

test('the API’s errors show next to each field, and what the owner typed stays', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminSettings(storeSettings),
    mockApi.adminEditSettings({
      status: 400,
      body: {
        error: 'invalid_input',
        fields: [
          { path: 'freeShippingThresholdYen', code: 'amount_too_high' },
          { path: 'contactEmail', code: 'invalid_email' },
          { path: 'tokushoho.address', code: 'too_long' },
        ],
      },
    }),
  );
  const user = userEvent.setup();
  renderRoute('/zh/admin/settings');
  const email = await screen.findByRole('textbox', { name: '联系邮箱' });

  await user.clear(email);
  await user.type(email, 'nobody');
  await user.click(screen.getByRole('button', { name: '保存' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('请检查输入内容。');
  expect(email).toHaveAccessibleDescription(expect.stringContaining('请输入正确的邮箱地址。'));
  expect(email).toHaveValue('nobody');
  expect(screen.getByRole('textbox', { name: '免运费门槛（含税・日元）' })).toHaveAccessibleDescription(
    expect.stringContaining('请输入 99,999,999 日元以下的金额。'),
  );
  expect(screen.getByRole('textbox', { name: '所在地（地址）' })).toHaveAccessibleDescription('太长了。');
});

test('an amount that is no number is sent as typed, and a blank one as missing, for the API to say what is wrong', async () => {
  const requests: Request[] = [];
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminSettings(storeSettings),
    mockApi.adminEditSettings({ status: 409, body: { error: 'stale_version' } }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/settings');
  const fee = await screen.findByRole('textbox', { name: '国内送料（税込・円）' });

  await user.clear(fee);
  await user.type(fee, '1,000');
  await user.clear(screen.getByRole('textbox', { name: '送料無料になる金額（税込・円）' }));
  await user.click(screen.getByRole('button', { name: '保存する' }));

  await screen.findByRole('alert');
  expect(await requests[0]?.json()).toMatchObject({ shippingFeeYen: '1,000', freeShippingThresholdYen: null });
});

test('settings changed elsewhere are not overwritten: the owner loads the latest', async () => {
  let current = storeSettings;
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminSettings(() => current),
    mockApi.adminEditSettings({ status: 409, body: { error: 'stale_version' } }),
  );
  const user = userEvent.setup();
  renderRoute('/en/admin/settings');

  await user.click(await screen.findByRole('button', { name: 'Save' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('The store settings were changed elsewhere.');
  current = { ...storeSettings, shippingFeeYen: 500, version: 4 };
  await user.click(within(alert).getByRole('button', { name: 'Load the latest version' }));

  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'Shipping within Japan (yen, tax incl.)' })).toHaveValue('500'),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a policy page is saved in every locale at once, with the version the owner saw', async () => {
  const requests: Request[] = [];
  let current: AdminPolicyPage = { policy: 'privacy', body: null, version: 0 };
  const saved: AdminPolicyPage = { policy: 'privacy', body: { ja: '# 方針', zh: '政策', en: 'Policy' }, version: 1 };
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminPolicy(() => current),
    mockApi.adminEditPolicy({ status: 200, body: saved }, requests),
  );
  const user = userEvent.setup();
  renderRoute('/admin/settings/policies/privacy');
  expect(await screen.findByRole('heading', { level: 1, name: 'プライバシーポリシー' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'サイトで見る' })).toHaveAttribute('href', '/privacy');

  await user.type(screen.getByRole('textbox', { name: '日本語（必須）' }), '# 方針');
  await user.type(screen.getByRole('textbox', { name: '中文' }), '政策');
  await user.type(screen.getByRole('textbox', { name: 'English' }), 'Policy');
  current = saved;
  await user.click(screen.getByRole('button', { name: '保存する' }));

  expect(await screen.findByRole('status')).toHaveTextContent('保存しました。');
  expect(new URL(requests[0]?.url ?? '').pathname).toBe('/api/admin/policies/privacy');
  expect(requests[0]?.headers.get('X-CSRF-Token')).toBe(ownerSession.csrfToken);
  expect(await requests[0]?.json()).toEqual({ body: { ja: '# 方針', zh: '政策', en: 'Policy' }, version: 0 });
});

test('moving straight to another policy page shows its own text, not the one typed before', async () => {
  let current: AdminPolicyPage = { policy: 'terms', body: { ja: '規約の本文' }, version: 1 };
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminPolicy(() => current),
  );
  const { router } = renderRoute('/admin/settings/policies/terms');
  expect(await screen.findByRole('textbox', { name: '日本語（必須）' })).toHaveValue('規約の本文');

  current = { policy: 'privacy', body: { ja: '個人情報の本文' }, version: 1 };
  await act(() => router.navigate('/admin/settings/policies/privacy'));

  expect(await screen.findByRole('heading', { level: 1, name: 'プライバシーポリシー' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '日本語（必須）' })).toHaveValue('個人情報の本文');
});

test('a policy page without its Japanese text is refused next to that box', async () => {
  server.use(
    mockApi.adminSession(ownerSession),
    mockApi.adminPolicy({ policy: 'terms', body: null, version: 0 }),
    mockApi.adminEditPolicy({
      status: 400,
      body: { error: 'invalid_input', fields: [{ path: 'body.ja', code: 'required' }] },
    }),
  );
  const user = userEvent.setup();
  renderRoute('/admin/settings/policies/terms');

  await user.click(await screen.findByRole('button', { name: '保存する' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('入力内容を確認してください。');
  expect(screen.getByRole('textbox', { name: '日本語（必須）' })).toHaveAccessibleDescription('入力してください。');
});

test('there is no page to edit for any other policy', async () => {
  server.use(mockApi.adminSession(ownerSession));

  renderRoute('/admin/settings/policies/cookies');

  expect(await screen.findByRole('heading', { level: 1, name: '管理画面を表示できませんでした' })).toBeInTheDocument();
});
