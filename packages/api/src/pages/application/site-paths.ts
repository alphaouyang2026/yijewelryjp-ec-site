import { LOCALES, type Locale } from '../../shared-kernel/locale';

// The site's page paths, as packages/web's paths.ts and i18n/locales.ts have them (ADR 0004).

const PATH_PREFIXES: Record<Locale, string> = { ja: '', zh: '/zh', en: '/en' };

export const productPath = (slug: string) => `/products/${encodeURIComponent(slug)}`;
export const categoryPath = (slug: string) => `/categories/${encodeURIComponent(slug)}`;

/** The page path `path` in `locale`: '/cart' in zh is '/zh/cart', '/' is '/zh/'. */
export function localizedPath(locale: Locale, path: string): string {
  return `${PATH_PREFIXES[locale]}${path}`;
}

/**
 * The locale a URL's path is in, and the page it is for, without the locale's
 * prefix or a slash at the end: '/zh/cart/' is '/cart' in zh, '/zh' its home page.
 */
export function pageOfPath(urlPath: string): { locale: Locale; path: string } {
  const locale =
    LOCALES.find((candidate) => {
      const prefix = PATH_PREFIXES[candidate];
      return prefix !== '' && (urlPath === prefix || urlPath.startsWith(`${prefix}/`));
    }) ?? 'ja';
  const path = urlPath.slice(PATH_PREFIXES[locale].length).replace(/\/$/, '');
  return { locale, path: path || '/' };
}
