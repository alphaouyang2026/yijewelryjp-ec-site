// The web package imports only this module, and only its types (Hono RPC).
export type { AppType } from './app';
export type { Locale } from './shared-kernel/locale';
export type { ProductTextField } from './catalog/domain/product';
export type { AdminInvalidCsrfToken, AdminUnauthorized, CsrfHeader } from './identity/interface/owner-only';
export type { PolicyKind } from './store/domain/policy-page';
export type { TokushohoField } from './store/domain/store-settings';
