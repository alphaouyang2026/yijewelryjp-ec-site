import type { Database } from '../../platform/dynamodb';
import type { LocalizedText } from '../../shared-kernel/localized-text';
import type { PolicyKind, PolicyPageRepository } from '../domain/policy-page';
import { findStoreItem, putStoreItem } from './store-items';

type PolicyContent = { body: LocalizedText; updatedAt: string };

const keyOf = (kind: PolicyKind) => `POLICY#${kind}`;

export function dynamoDbPolicyPageRepository(db: Database): PolicyPageRepository {
  return {
    async find(kind) {
      const item = await findStoreItem<PolicyContent>(db, keyOf(kind));
      return item && { kind, body: item.body, updatedAt: new Date(item.updatedAt), version: item.version };
    },
    async save(page) {
      const content: PolicyContent = { body: page.body, updatedAt: page.updatedAt.toISOString() };
      const version = await putStoreItem(db, keyOf(page.kind), content, page.version);
      return version === 'stale' ? 'stale' : { ...page, version };
    },
  };
}
