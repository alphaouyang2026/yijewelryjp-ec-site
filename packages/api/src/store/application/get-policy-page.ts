import type { Locale } from '../../shared-kernel/locale';
import { contentLocale, textIn } from '../../shared-kernel/localized-text';
import { POLICY_KINDS, type PolicyKind, type PolicyPageRepository } from '../domain/policy-page';
import { policyHtml } from './policy-html';

export { POLICY_KINDS, type PolicyKind };

/** A policy page as the store shows it. */
export type PolicyPageView = {
  /** The page's text, safe to put in a page; null until the owner writes it. */
  html: string | null;
  /** The locale `html` is in: Japanese where the page has no translation. */
  contentLocale: Locale;
  /** `html` is a translation, of which the Japanese version is the authoritative one. */
  translated: boolean;
  updatedAt: string | null;
};

export type GetPolicyPage = (query: { kind: PolicyKind; locale: Locale }) => Promise<PolicyPageView>;

/** Query: a policy page's text in `locale`, or in Japanese when it has no such translation. */
export function getPolicyPage(deps: { policyPages: PolicyPageRepository }): GetPolicyPage {
  return async ({ kind, locale }) => {
    const page = await deps.policyPages.find(kind);
    if (!page) return { html: null, contentLocale: 'ja', translated: false, updatedAt: null };
    const htmlLocale = contentLocale(page.body, locale);
    return {
      html: policyHtml(textIn(page.body, locale)),
      contentLocale: htmlLocale,
      translated: htmlLocale !== 'ja',
      updatedAt: page.updatedAt.toISOString(),
    };
  };
}
