import { data, type LoaderFunctionArgs } from 'react-router';
import { api } from '../../../../api';
import { POLICIES } from '../../../../paths';

/** The store settings, as the admin edits them. */
export async function adminSettingsLoader() {
  const res = await api.admin.settings.$get();
  if (!res.ok) throw new Error(`Store settings request failed with status ${res.status}`);
  return res.json();
}

/** The policy page to edit; the admin's error page if there is none of that name. */
export async function adminPolicyLoader({ params }: LoaderFunctionArgs) {
  const policy = POLICIES.find((kind) => kind === params.policy);
  if (!policy) throw data(null, { status: 404 });
  const res = await api.admin.policies[':policy'].$get({ param: { policy } });
  if (!res.ok) throw new Error(`Policy page request failed with status ${res.status}`);
  return res.json();
}
