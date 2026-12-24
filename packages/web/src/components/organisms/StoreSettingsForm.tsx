import { useState, type FormEvent } from 'react';
import type { AdminStoreSettings } from '../../api';
import { TOKUSHOHO_FIELDS, type FieldErrors, type SettingsFormValues } from '../../adminForms';
import { LOCALES, localeName, type Locale } from '../../i18n/locales';
import { useMessages } from '../../i18n/useMessages';
import { Button } from '../atoms/Button';
import { SelectInput } from '../atoms/SelectInput';
import { TextInput } from '../atoms/TextInput';
import { FormField } from '../molecules/FormField';
import styles from './SettingsForms.module.css';

/**
 * The form of the store settings: shipping, contact, the owner's notices, and
 * the items of the tokushoho notice, above which it says what the stored
 * notice still lacks (`missing`). It hands what the owner typed to `onSubmit`;
 * `errors` are the API's field errors, shown by each field.
 */
export function StoreSettingsForm({
  initial,
  missing,
  errors,
  submitting,
  onSubmit,
}: {
  initial: SettingsFormValues;
  missing: AdminStoreSettings['missingFromTokushoho'];
  errors: FieldErrors;
  submitting: boolean;
  onSubmit: (values: SettingsFormValues) => void;
}) {
  const messages = useMessages().admin;
  const text = messages.settings;
  const [values, setValues] = useState(initial);
  const change = (changed: Partial<SettingsFormValues>) => setValues((current) => ({ ...current, ...changed }));
  const errorOf = (path: string) => {
    const code = errors[path];
    return code && messages.fieldErrors[code];
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(values);
  }

  return (
    <form noValidate onSubmit={submit} className={styles.form}>
      {missing.length > 0 && (
        <p className={styles.missing}>
          {text.missing(missing.map((item) => (item === 'contactEmail' ? text.contactEmail : text.tokushoho[item])))}
        </p>
      )}
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{text.shippingTitle}</legend>
        <FormField label={text.shippingFee} error={errorOf('shippingFeeYen')}>
          {(control) => (
            <TextInput
              {...control}
              inputMode="numeric"
              value={values.shippingFeeYen}
              onChange={(event) => change({ shippingFeeYen: event.target.value })}
            />
          )}
        </FormField>
        <FormField
          label={text.freeShippingThreshold}
          hint={text.freeShippingThresholdHint}
          error={errorOf('freeShippingThresholdYen')}
        >
          {(control) => (
            <TextInput
              {...control}
              inputMode="numeric"
              value={values.freeShippingThresholdYen}
              onChange={(event) => change({ freeShippingThresholdYen: event.target.value })}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{text.contactTitle}</legend>
        <FormField label={text.contactEmail} hint={text.contactEmailHint} error={errorOf('contactEmail')}>
          {(control) => (
            <TextInput
              {...control}
              type="email"
              value={values.contactEmail}
              onChange={(event) => change({ contactEmail: event.target.value })}
            />
          )}
        </FormField>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{text.noticeTitle}</legend>
        <FormField label={text.ownerNoticeLocale} hint={text.ownerNoticeLocaleHint} error={errorOf('ownerNoticeLocale')}>
          {(control) => (
            <SelectInput
              {...control}
              value={values.ownerNoticeLocale}
              onChange={(event) => change({ ownerNoticeLocale: event.target.value as Locale })}
            >
              {LOCALES.map((locale) => (
                <option key={locale} value={locale}>
                  {localeName(locale)}
                </option>
              ))}
            </SelectInput>
          )}
        </FormField>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{text.tokushohoTitle}</legend>
        <p className={styles.hint}>{text.tokushohoHint}</p>
        {TOKUSHOHO_FIELDS.map((field) => (
          <FormField
            key={field}
            label={text.tokushoho[field]}
            hint={field === 'extraCharges' ? text.extraChargesHint : undefined}
            error={errorOf(`tokushoho.${field}`)}
          >
            {(control) => (
              <TextInput
                {...control}
                multiline
                rows={2}
                lang="ja"
                value={values.tokushoho[field]}
                onChange={(event) => change({ tokushoho: { ...values.tokushoho, [field]: event.target.value } })}
              />
            )}
          </FormField>
        ))}
      </fieldset>
      <p className={styles.hint}>{text.cacheHint}</p>
      <Button type="submit" variant="primary" disabled={submitting} className={styles.submit}>
        {text.save}
      </Button>
    </form>
  );
}
