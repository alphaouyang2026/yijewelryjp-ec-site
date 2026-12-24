import { Hono } from 'hono';
import { PUBLIC_CACHE } from '../../interface/cache-control';
import { localeQuery } from '../../interface/locale-query';
import type { GetPolicyPage } from '../application/get-policy-page';
import type { GetStoreInfo } from '../application/get-store-info';
import type { GetTokushoho } from '../application/get-tokushoho';
import { policyParam } from './policy-param';

/** What every store page shows of the store settings: the shipping rates and the contact email. */
export function storeRoutes(getStoreInfo: GetStoreInfo) {
  return new Hono().get('/', async (c) => {
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json(await getStoreInfo(), 200);
  });
}

/** The tokushoho notice: in Japanese whatever the page's locale, so it takes none. */
export function tokushohoRoutes(getTokushoho: GetTokushoho) {
  return new Hono().get('/', async (c) => {
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json(await getTokushoho(), 200);
  });
}

/** The policy pages, their text rendered to safe HTML. */
export function policyRoutes(getPolicyPage: GetPolicyPage) {
  return new Hono().get('/:policy', policyParam, localeQuery, async (c) => {
    const page = await getPolicyPage({ kind: c.req.valid('param').policy, locale: c.req.valid('query').locale });
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json(page, 200);
  });
}
