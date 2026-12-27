import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { noStoreUnlessAllowed, PUBLIC_CACHE } from '../../interface/cache-control';
import { requestFailure } from '../../interface/request-failure';
import { LOCALES } from '../../shared-kernel/locale';
import type { Logger } from '../../shared-kernel/logger';
import type { DescribePage } from '../application/describe-page';
import type { ListIndexedPages } from '../application/list-indexed-pages';
import { localizedPath } from '../application/site-paths';
import { htmlShell } from './html-shell';
import { escapeMarkup, pageInEachLocale, pageUrl } from './page-urls';

/** Where the site is, and whether search engines may list it. */
export type Site = {
  /** Without a slash at the end: https://shop.example.com. */
  url: string;
  /** False on staging, a copy of the shop that must not show up in search results. */
  indexed: boolean;
};

/** Paths search engines are to leave alone. Not /api: they run the pages, which read their data there. */
const PRIVATE_PATHS = ['/admin', '/cart', '/checkout', '/orders'];

/**
 * The HTML of every page of the site: the React app's shell, with what search
 * engines and link previews read of the page; and the sitemap and robots.txt.
 * The page itself is React's, in the browser. So when a page cannot be
 * described, the plain shell is still sent (with a 500), and React shows what it can.
 */
export function pageRoutes(deps: {
  describePage: DescribePage;
  listIndexedPages: ListIndexedPages;
  logger: Logger;
  site: Site;
  /** packages/web's index.html, as built. */
  shellHtml: string;
}) {
  const { site } = deps;
  const shell = htmlShell({ html: deps.shellHtml, siteUrl: site.url });
  const logFailure = requestFailure(deps.logger);

  return new Hono()
    .onError(async (error, c) => {
      const failure = await logFailure(error, c);
      return c.html(shell.plain, failure.status as ContentfulStatusCode, { 'Cache-Control': 'no-store' });
    })
    .use(noStoreUnlessAllowed)
    .use(async (c, next) => {
      await next();
      if (!site.indexed) c.header('X-Robots-Tag', 'noindex');
    })
    .get('/robots.txt', (c) => {
      const rules = LOCALES.flatMap((locale) => PRIVATE_PATHS.map((path) => `Disallow: ${localizedPath(locale, path)}`));
      c.header('Cache-Control', PUBLIC_CACHE);
      return c.text(['User-agent: *', ...rules, '', `Sitemap: ${site.url}/sitemap.xml`, ''].join('\n'));
    })
    .get('/sitemap.xml', async (c) => {
      const paths = await deps.listIndexedPages();
      c.header('Cache-Control', PUBLIC_CACHE);
      return c.body(sitemap(site.url, paths), 200, { 'Content-Type': 'application/xml; charset=utf-8' });
    })
    .get('*', async (c) => {
      const page = await deps.describePage(c.req.path);
      if (page.kind === 'not_found') return c.html(shell.of(page), 404);
      c.header('Cache-Control', PUBLIC_CACHE);
      return c.html(shell.of(page), 200);
    });
}

/** Each page once per locale, each naming the page's other locales. */
function sitemap(siteUrl: string, paths: string[]): string {
  const entries = paths.flatMap((path) => {
    const alternates = pageInEachLocale(siteUrl, path).map(
      ({ hreflang, href }) => `<xhtml:link rel="alternate" hreflang="${hreflang}" href="${escapeMarkup(href)}"/>`,
    );
    return LOCALES.map((locale) => `<url><loc>${escapeMarkup(pageUrl(siteUrl, locale, path))}</loc>${alternates.join('')}</url>`);
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');
}
