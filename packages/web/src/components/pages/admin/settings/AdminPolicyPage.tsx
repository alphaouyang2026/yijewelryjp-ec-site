import { useState } from 'react';
import { useLoaderData } from 'react-router';
import { useAdminChanges } from '../../../../adminChanges';
import { textValues, type FieldErrors, type LocalizedValues } from '../../../../adminForms';
import { api } from '../../../../api';
import { useMessages } from '../../../../i18n/useMessages';
import { paths } from '../../../../paths';
import { LocalizedLink } from '../../../atoms/LocalizedLink';
import { AdminPageHeading } from '../../../molecules/AdminPageHeading';
import { AdminChangeNotice } from '../../../organisms/AdminChangeNotice';
import { PolicyForm } from '../../../organisms/PolicyForm';
import { useCsrfHeaders } from '../adminSession';
import type { adminPolicyLoader } from './adminSettingsLoaders';

/**
 * A policy page's edit page: its Markdown in each locale, saved together with
 * the version the page loaded, as the store settings are.
 */
export function AdminPolicyPage() {
  const { policy, body, version } = useLoaderData<typeof adminPolicyLoader>();
  const messages = useMessages();
  const text = messages.admin.policy;
  const headers = useCsrfHeaders();
  const changes = useAdminChanges<'saved'>();
  const [errors, setErrors] = useState<FieldErrors>({});

  const save = (edited: LocalizedValues) =>
    changes.send(
      () => api.admin.policies[':policy'].$put({ param: { policy }, json: { body: edited, version } }, { headers }),
      { done: 'saved', onStored: () => setErrors({}), onInvalid: setErrors },
    );

  async function reload() {
    setErrors({});
    await changes.reload();
  }

  return (
    <>
      <AdminPageHeading title={messages.policyPage.titles[policy]}>
        <LocalizedLink to={paths.policy(policy)} variant="buttonOutline">
          {text.view}
        </LocalizedLink>
        <LocalizedLink to={paths.adminSection('settings')} variant="buttonOutline">
          {text.back}
        </LocalizedLink>
      </AdminPageHeading>
      <AdminChangeNotice
        notice={changes.notice}
        doneText={{ saved: messages.admin.settings.saved }}
        staleText={text.stale}
        onReload={reload}
      />
      <PolicyForm
        // Another page, or another version of it, starts the form afresh.
        key={`${policy}-${version}`}
        initial={textValues(body)}
        errors={errors}
        submitting={changes.busy}
        onSubmit={save}
      />
    </>
  );
}
