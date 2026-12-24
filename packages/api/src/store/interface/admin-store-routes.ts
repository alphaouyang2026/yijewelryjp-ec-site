import { Hono } from 'hono';
import * as z from 'zod';
import {
  failsWithCode,
  localizedText,
  missingOr,
  nonNegativeInteger,
  text,
  version,
} from '../../interface/form-fields';
import { jsonBody } from '../../interface/json-body';
import { LOCALES } from '../../shared-kernel/locale';
import { MAX_POLICY_LENGTH, type EditPolicyPage, type GetAdminPolicyPage } from '../application/manage-policy-pages';
import {
  MAX_SETTING_YEN,
  TOKUSHOHO_FIELDS,
  type EditSettings,
  type GetAdminSettings,
  type TokushohoField,
} from '../application/manage-settings';
import { policyParam } from './policy-param';

const TOKUSHOHO_TEXT_MAX = 1_000;
/** The longest an email address can be. */
const EMAIL_MAX = 254;

/** Why a field of the settings form was refused, besides the generic codes (see json-body). */
const SETTINGS_FIELD_ERROR_CODES = [
  /** An amount above ¥99,999,999. */
  'amount_too_high',
  'invalid_email',
] as const;

type SettingsFieldErrorCode = (typeof SETTINGS_FIELD_ERROR_CODES)[number];

const failsWith = failsWithCode<SettingsFieldErrorCode>;

const amount = nonNegativeInteger.max(MAX_SETTING_YEN, failsWith('amount_too_high'));

const tokushohoText = text(TOKUSHOHO_TEXT_MAX);

/** The whole of the settings, with the version the owner saw. The contact email and the notice's items may be blank. */
const settingsBody = z.object({
  shippingFeeYen: amount,
  freeShippingThresholdYen: amount,
  contactEmail: text(EMAIL_MAX).refine(
    (value) => value === '' || z.email().safeParse(value).success,
    failsWith('invalid_email'),
  ),
  ownerNoticeLocale: z.enum(LOCALES, { error: missingOr('invalid') }),
  tokushoho: z.object(
    Object.fromEntries(TOKUSHOHO_FIELDS.map((field) => [field, tokushohoText])) as Record<
      TokushohoField,
      typeof tokushohoText
    >,
    { error: missingOr('invalid') },
  ),
  version,
});

/** A policy page's Markdown in each locale (Japanese required), with the version the owner saw. */
const policyBody = z.object({ body: localizedText(MAX_POLICY_LENGTH), version });

/** The admin's store settings, behind the owner-only guard (mounted in the admin route group). */
export function adminSettingsRoutes(useCases: { getAdminSettings: GetAdminSettings; editSettings: EditSettings }) {
  return new Hono()
    .get('/', async (c) => c.json(await useCases.getAdminSettings(), 200))
    .put('/', jsonBody(settingsBody, SETTINGS_FIELD_ERROR_CODES), async (c) => {
      const change = await useCases.editSettings(c.req.valid('json'));
      if (change.outcome === 'stale') return c.json({ error: 'stale_version' } as const, 409);
      return c.json(change.changed, 200);
    });
}

/** The admin's policy pages, behind the owner-only guard (mounted in the admin route group). */
export function adminPolicyRoutes(useCases: { getAdminPolicyPage: GetAdminPolicyPage; editPolicyPage: EditPolicyPage }) {
  return new Hono()
    .get('/:policy', policyParam, async (c) => c.json(await useCases.getAdminPolicyPage(c.req.valid('param').policy), 200))
    .put('/:policy', policyParam, jsonBody(policyBody), async (c) => {
      const change = await useCases.editPolicyPage({ kind: c.req.valid('param').policy, ...c.req.valid('json') });
      if (change.outcome === 'stale') return c.json({ error: 'stale_version' } as const, 409);
      return c.json(change.changed, 200);
    });
}
