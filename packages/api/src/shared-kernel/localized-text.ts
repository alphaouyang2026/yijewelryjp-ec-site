import type { Locale } from './locale';

/**
 * A piece of text kept per locale. Japanese is required; the other locales are
 * optional and fall back to the Japanese text.
 */
export type LocalizedText = Readonly<{ ja: string } & Partial<Record<Exclude<Locale, 'ja'>, string>>>;

/** The text in `locale`, or the Japanese text when that translation is missing or blank. */
export function textIn(text: LocalizedText, locale: Locale): string {
  return text[contentLocale(text, locale)] ?? text.ja;
}

/** The locale `textIn` finds the text in: `locale`, or Japanese when that translation is missing or blank. */
export function contentLocale(text: LocalizedText, locale: Locale): Locale {
  return text[locale]?.trim() ? locale : 'ja';
}
