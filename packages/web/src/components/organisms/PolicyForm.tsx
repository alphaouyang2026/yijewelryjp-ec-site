import { useState, type FormEvent } from 'react';
import type { FieldErrors, LocalizedValues } from '../../adminForms';
import { useMessages } from '../../i18n/useMessages';
import { Button } from '../atoms/Button';
import { LocalizedTextField } from '../molecules/LocalizedTextField';
import styles from './SettingsForms.module.css';

/** How many lines of a policy page's text each box shows. */
const ROWS = 16;

/** The form of a policy page's Markdown, per locale. `errors` are the API's field errors, shown by each box. */
export function PolicyForm({
  initial,
  errors,
  submitting,
  onSubmit,
}: {
  initial: LocalizedValues;
  errors: FieldErrors;
  submitting: boolean;
  onSubmit: (body: LocalizedValues) => void;
}) {
  const text = useMessages().admin;
  const [body, setBody] = useState(initial);
  const errorOf = (path: string) => {
    const code = errors[path];
    return code && text.fieldErrors[code];
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(body);
  }

  return (
    <form noValidate onSubmit={submit} className={styles.form}>
      <LocalizedTextField
        label={text.policy.body}
        hint={text.policy.bodyHint}
        required
        multiline
        rows={ROWS}
        value={body}
        onChange={setBody}
        errors={{ ja: errorOf('body.ja'), zh: errorOf('body.zh'), en: errorOf('body.en') }}
      />
      <p className={styles.hint}>{text.settings.cacheHint}</p>
      <Button type="submit" variant="primary" disabled={submitting} className={styles.submit}>
        {text.settings.save}
      </Button>
    </form>
  );
}
