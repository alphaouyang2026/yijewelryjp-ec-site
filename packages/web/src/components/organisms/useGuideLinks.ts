import type { PolicyKind } from '@yi/api';
import { useMessages } from '../../i18n/useMessages';
import { paths } from '../../paths';
import type { NavLinkItem } from '../molecules/NavLinkList';

/** The shopping guide's pages: the policy pages and the tokushoho notice. */
export function useGuideLinks(): NavLinkItem[] {
  const text = useMessages();
  const policyLink = (policy: PolicyKind) => ({ to: paths.policy(policy), text: text.policyPage.titles[policy] });
  return [
    policyLink('shipping-returns'),
    { to: paths.tokushoho, text: text.tokushohoPage.title },
    policyLink('privacy'),
    policyLink('terms'),
  ];
}
