import { assert } from 'vitest';
import type { Owner } from './admin-orders';
import type { Api } from './shopping';

// What the owner does to the store settings and the policy pages in the
// admin, as the API's tests share them.

type SettingsBody = Parameters<Owner['client']['api']['admin']['settings']['$put']>[0]['json'];

/** The store settings as the admin shows them. */
export async function adminSettings(owner: Owner) {
  const res = await owner.client.api.admin.settings.$get();
  assert(res.status === 200);
  return res.json();
}

/** The owner changes `changes` in the settings form, the rest as it is, and saves it: the API's answer. */
export async function editSettings(owner: Owner, changes: Partial<SettingsBody>) {
  const json = { ...(await adminSettings(owner)), ...changes };
  return owner.client.api.admin.settings.$put({ json }, { headers: owner.headers });
}

/** The owner saves `changes` to the store settings. */
export async function saveSettings(api: Api, changes: Partial<SettingsBody>) {
  const res = await editSettings(await api.owner(), changes);
  assert(res.status === 200);
  return res.json();
}

export type Policy = 'privacy' | 'terms' | 'shipping-returns';

/** The owner saves the policy page from `version` (0: not written yet): the API's answer. */
export function editPolicy(owner: Owner, policy: Policy, body: { ja: string; zh?: string; en?: string }, version = 0) {
  return owner.client.api.admin.policies[':policy'].$put(
    { param: { policy }, json: { body, version } },
    { headers: owner.headers },
  );
}
