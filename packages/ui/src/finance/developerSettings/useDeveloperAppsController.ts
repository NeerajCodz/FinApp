import React from 'react';
import type { ApiScope } from '@convex/publicApi/scopes';
import {
  DEFAULT_DEVELOPER_SCOPES,
  formatDeveloperError,
  validateOAuthAppInput,
  type CreateDeveloperAppArgs,
  type OAuthAppFormState,
} from './helpers';

export type DeveloperOAuthAppRecord<TId = string> = {
  id: TId;
};

export type RevealedDeveloperSecret = {
  label: string;
  value: string;
};

export type UseDeveloperAppsControllerOptions<
  TApp extends DeveloperOAuthAppRecord<TId>,
  TId = TApp['id'],
> = {
  apps: readonly TApp[] | undefined;
  createApp: (args: CreateDeveloperAppArgs) => Promise<{
    clientId: string;
    clientSecret?: string | null;
  }>;
  rotateAppSecret: (args: { appId: TId }) => Promise<{ clientSecret: string }>;
  deleteApp: (args: { appId: TId }) => Promise<unknown>;
};

const INITIAL_APP_FORM: OAuthAppFormState = {
  name: '',
  description: '',
  logoUrl: '',
  homepageUrl: '',
  redirectUris: '',
  clientType: 'confidential',
};

export function useDeveloperAppsController<
  TApp extends DeveloperOAuthAppRecord<TId>,
  TId = TApp['id'],
>({ apps, createApp, rotateAppSecret, deleteApp }: UseDeveloperAppsControllerOptions<TApp, TId>) {
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState<OAuthAppFormState>(() => ({ ...INITIAL_APP_FORM }));
  const [scopes, setScopes] = React.useState<ApiScope[]>(() => [...DEFAULT_DEVELOPER_SCOPES]);
  const [revealed, setRevealed] = React.useState<RevealedDeveloperSecret | null>(null);
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const submitLock = React.useRef(false);

  function setField<K extends keyof OAuthAppFormState>(key: K, value: OAuthAppFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(): Promise<boolean> {
    if (submitLock.current) return false;
    const validated = validateOAuthAppInput({ ...form, scopes });
    if (!validated.ok) {
      setMessage(validated.error);
      return false;
    }

    submitLock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const app = await createApp(validated.data);
      setCreating(false);
      setForm({ ...INITIAL_APP_FORM });
      setScopes([...DEFAULT_DEVELOPER_SCOPES]);
      setRevealed({
        label: `Client ID ${app.clientId}${app.clientSecret ? ' — client secret' : ''}`,
        value: app.clientSecret ?? app.clientId,
      });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not register the app'));
      return false;
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  async function rotateSecret(appId: TId): Promise<boolean> {
    setMessage('');
    try {
      const result = await rotateAppSecret({ appId });
      setRevealed({ label: 'New client secret', value: result.clientSecret });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not rotate the secret'));
      return false;
    }
  }

  async function removeApp(appId: TId): Promise<boolean> {
    setMessage('');
    try {
      await deleteApp({ appId });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not delete the app'));
      return false;
    }
  }

  return {
    apps,
    creating,
    setCreating,
    form,
    setField,
    scopes,
    setScopes,
    revealed,
    clearRevealed: () => setRevealed(null),
    message,
    clearMessage: () => setMessage(''),
    busy,
    submit,
    rotateSecret,
    removeApp,
  };
}
