import type { Clock } from '../../shared-kernel/clock';
import type { LocalizedText } from '../../shared-kernel/localized-text';
import {
  MAX_POLICY_LENGTH,
  type PolicyKind,
  type PolicyPage,
  type PolicyPageRepository,
} from '../domain/policy-page';

export { MAX_POLICY_LENGTH };

type Deps = { policyPages: PolicyPageRepository };

/** A policy page as the admin edits it: its Markdown per locale, null (at version 0) until it is written. */
export type AdminPolicyPage = { policy: PolicyKind; body: LocalizedText | null; version: number };

const adminPolicyPage = ({ kind, body, version }: PolicyPage): AdminPolicyPage => ({ policy: kind, body, version });

export type GetAdminPolicyPage = (kind: PolicyKind) => Promise<AdminPolicyPage>;

/** Use case: the owner opens a policy page to edit it. */
export function getAdminPolicyPage(deps: Deps): GetAdminPolicyPage {
  return async (kind) => {
    const page = await deps.policyPages.find(kind);
    return page ? adminPolicyPage(page) : { policy: kind, body: null, version: 0 };
  };
}

export type EditPolicyPage = (command: {
  kind: PolicyKind;
  body: LocalizedText;
  version: number;
}) => Promise<{ outcome: 'changed'; changed: AdminPolicyPage } | { outcome: 'stale' }>;

/** Use case: the owner saves a policy page, in every locale at once, as of the version they saw. */
export function editPolicyPage(deps: Deps & { clock: Clock }): EditPolicyPage {
  return async (page) => {
    const saved = await deps.policyPages.save({ ...page, updatedAt: deps.clock.now() });
    return saved === 'stale' ? { outcome: 'stale' } : { outcome: 'changed', changed: adminPolicyPage(saved) };
  };
}
