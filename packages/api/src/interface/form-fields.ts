import * as z from 'zod';
import type { GenericFieldErrorCode } from './json-body';

// The fields the admin's forms have in common, for any module's forms. Each
// error message is a field error code (see json-body). Strings are trimmed first.

/** Zod's error option for a check that fails with field error `code`: a generic one, or a module's own. */
export const failsWithCode = <Code extends string = GenericFieldErrorCode>(code: Code) => ({ error: code });

/** A missing value is 'required'; a value of the wrong type, `wrongType`. */
export const missingOr =
  (wrongType: GenericFieldErrorCode) =>
  (issue: { input?: unknown }): GenericFieldErrorCode =>
    issue.input === undefined || issue.input === null ? 'required' : wrongType;

/** A text that may be blank. */
export const text = (max: number) =>
  z.string({ error: missingOr('invalid') }).trim().max(max, failsWithCode('too_long'));

export const requiredText = (max: number) => text(max).min(1, failsWithCode('required'));

/** A translation: blank means not entered, and then the Japanese text is shown. */
export const translation = (max: number) =>
  text(max)
    .optional()
    .transform((value) => value || undefined);

/** A text kept per locale: Japanese required, Chinese and English optional. */
export const localizedText = (max: number) =>
  z.object({ ja: requiredText(max), zh: translation(max), en: translation(max) }, { error: missingOr('invalid') });

/** Yen or units: a whole number, zero or more. */
export const nonNegativeInteger = z
  .number({ error: missingOr('non_negative_integer') })
  .int(failsWithCode('non_negative_integer'))
  .min(0, failsWithCode('non_negative_integer'));

/**
 * The version of what the owner changes, as the owner saw it: 0 for what was
 * never saved, or was stored before it had versions.
 */
export const version = z.number({ error: 'invalid' }).int({ error: 'invalid' }).min(0, { error: 'invalid' });
