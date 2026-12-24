import type { LocalizedText } from '../../shared-kernel/localized-text';

/** The policy pages, each named as in its URL: privacy policy, terms of use, shipping and returns. */
export const POLICY_KINDS = ['privacy', 'terms', 'shipping-returns'] as const;

export type PolicyKind = (typeof POLICY_KINDS)[number];

/** The most characters a policy page's text may have in each locale (a DynamoDB item holds at most 400 KB). */
export const MAX_POLICY_LENGTH = 20_000;

/** A policy page the owner has written. */
export type PolicyPage = {
  readonly kind: PolicyKind;
  /** Markdown, per locale; the Japanese text is the authoritative one. */
  readonly body: LocalizedText;
  readonly updatedAt: Date;
  /** 1 when first saved, one more with each save. */
  readonly version: number;
};

export interface PolicyPageRepository {
  /** The page as last saved; undefined if the owner has not written it. */
  find(kind: PolicyKind): Promise<PolicyPage | undefined>;
  /**
   * Stores `page` as the next version (`page.version` is the one the change
   * was made from, 0 for a page not written yet) and returns it as stored;
   * 'stale' (and nothing stored) if the stored one is no longer at that version.
   */
  save(page: PolicyPage): Promise<PolicyPage | 'stale'>;
}
