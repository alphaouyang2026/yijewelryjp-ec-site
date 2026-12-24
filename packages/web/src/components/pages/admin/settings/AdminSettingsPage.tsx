import { useState } from 'react';
import { useLoaderData } from 'react-router';
import { useAdminChanges } from '../../../../adminChanges';
import { settingsContent, settingsValues, type FieldErrors, type SettingsFormValues } from '../../../../adminForms';
import { api } from '../../../../api';
import { useMessages } from '../../../../i18n/useMessages';
import { AdminPageHeading } from '../../../molecules/AdminPageHeading';
import { AdminChangeNotice } from '../../../organisms/AdminChangeNotice';
import { PolicyPageLinks } from '../../../organisms/PolicyPageLinks';
import { StoreSettingsForm } from '../../../organisms/StoreSettingsForm';
import { useCsrfHeaders } from '../adminSession';
import type { adminSettingsLoader } from './adminSettingsLoaders';

/**
 * The store settings, saved all together with the version the page loaded; if
 * someone changed them since, the page says so and the owner loads the latest
 * (which resets the form) before trying again. Links lead to the policy pages.
 */
export function AdminSettingsPage() {
  const settings = useLoaderData<typeof adminSettingsLoader>();
  const messages = useMessages().admin;
  const text = messages.settings;
  const headers = useCsrfHeaders();
  const changes = useAdminChanges<'saved'>();
  const [errors, setErrors] = useState<FieldErrors>({});

  const save = (values: SettingsFormValues) =>
    changes.send(
      () => api.admin.settings.$put({ json: { ...settingsContent(values), version: settings.version } }, { headers }),
      { done: 'saved', onStored: () => setErrors({}), onInvalid: setErrors },
    );

  async function reload() {
    setErrors({});
    await changes.reload();
  }

  return (
    <>
      <AdminPageHeading title={messages.sections.settings} />
      <AdminChangeNotice
        notice={changes.notice}
        doneText={{ saved: text.saved }}
        staleText={text.stale}
        onReload={reload}
      />
      <StoreSettingsForm
        // Another version (saved, or loaded after a conflict) starts the form afresh from it.
        key={settings.version}
        initial={settingsValues(settings)}
        missing={settings.missingFromTokushoho}
        errors={errors}
        submitting={changes.busy}
        onSubmit={save}
      />
      <PolicyPageLinks />
    </>
  );
}
