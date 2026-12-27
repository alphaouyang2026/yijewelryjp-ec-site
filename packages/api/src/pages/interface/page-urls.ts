import { localizedPath } from '../application/site-paths';
import { LOCALES, type Locale } from '../../shared-kernel/locale';

/** Each locale's language tag, for `<html lang>` and hreflang: the frontend's (packages/web/src/i18n/locales.ts). */
export const LANGUAGE_TAGS: Record<Locale, string> = { ja: 'ja', zh: 'zh-Hans', en: 'en' };

/** A page's absolute URL in `locale`. */
export function pageUrl(siteUrl: string, locale: Locale, path: string): string {
  return `${siteUrl}${localizedPath(locale, path)}`;
}

/** The page in every locale, for hreflang; x-default, for any other language, is the Japanese one. */
export function pageInEachLocale(siteUrl: string, path: string): { hreflang: string; href: string }[] {
  return [
    ...LOCALES.map((locale) => ({ hreflang: LANGUAGE_TAGS[locale], href: pageUrl(siteUrl, locale, path) })),
    { hreflang: 'x-default', href: pageUrl(siteUrl, 'ja', path) },
  ];
}

/** Text as it is written in HTML and XML, in an attribute too. */
export function escapeMarkup(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
