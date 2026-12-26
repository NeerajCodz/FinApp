'use client';

import * as React from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  CLIENT_TYPES,
  formatDeveloperError,
  formatDeveloperTimestamp,
  SettingsGroup,
  SettingsLink,
  useDeveloperAppsController,
  type OAuthClientType,
} from '@finapp/ui/finance';
import { FormMessage, useConfirm } from '@finapp/ui/web';
import { ScopeChips, ScopePicker, SecretReveal } from './shared';
import styles from './developer.module.css';

/** OAuth apps you build (developer side). */
export function AppsSection({ live }: { live: boolean }) {
  const confirm = useConfirm();
  const apps = useQuery(api.publicApi.oauthApps.listMyApps, live ? {} : 'skip');
  const createApp = useMutation(api.publicApi.oauthApps.createApp);
  const rotate = useMutation(api.publicApi.oauthApps.rotateAppSecret);
  const remove = useMutation(api.publicApi.oauthApps.deleteApp);
  const [copyStatus, setCopyStatus] = React.useState('');

  const controller = useDeveloperAppsController({
    apps,
    createApp,
    rotateAppSecret: rotate,
    deleteApp: remove,
  });

  const setText =
    (key: Exclude<keyof typeof controller.form, 'clientType'>) =>
    (event: { currentTarget: { value: string } }) =>
      controller.setField(key, event.currentTarget.value);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    await controller.submit();
  }

  return (
    <SettingsGroup
      span
      title="Your OAuth apps"
      description="Let other people connect their FinApp to your app with OAuth 2.1 (authorization code + PKCE). You get a client id and, for server-side apps, a secret."
    >
      {controller.revealed ? (
        <SecretReveal
          label={controller.revealed.label}
          value={controller.revealed.value}
          onDone={controller.clearRevealed}
        />
      ) : null}
      {controller.creating ? (
        <form className={styles.form} onSubmit={onSubmit}>
          <label className={styles.field}>
            <span>App name</span>
            <input
              value={controller.form.name}
              maxLength={80}
              onChange={setText('name')}
              required
            />
          </label>
          <label className={styles.field}>
            <span>Description (shown on the consent screen)</span>
            <textarea
              value={controller.form.description}
              maxLength={300}
              onChange={setText('description')}
            />
          </label>
          <label className={styles.field}>
            <span>Logo URL (https)</span>
            <input value={controller.form.logoUrl} type="url" onChange={setText('logoUrl')} />
          </label>
          <label className={styles.field}>
            <span>Website (https)</span>
            <input
              value={controller.form.homepageUrl}
              type="url"
              onChange={setText('homepageUrl')}
            />
          </label>
          <label className={styles.field}>
            <span>Redirect URIs (one per line; https, or http://localhost for development)</span>
            <textarea
              value={controller.form.redirectUris}
              onChange={setText('redirectUris')}
              required
            />
          </label>
          <label className={styles.field}>
            <span>Client type</span>
            <select
              value={controller.form.clientType}
              onChange={(event) =>
                controller.setField('clientType', event.currentTarget.value as OAuthClientType)
              }
            >
              {CLIENT_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.field}>
            <span>Maximum scopes the app may request</span>
            <ScopePicker value={controller.scopes} onChange={controller.setScopes} />
          </div>
          <div className={styles.row}>
            <button type="submit" className={styles.primary} disabled={controller.busy}>
              Register app
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => controller.setCreating(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className={styles.form}>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.primary}
              disabled={!live}
              onClick={() => controller.setCreating(true)}
            >
              Register an app
            </button>
          </div>
        </div>
      )}
      <FormMessage variant="error" className={styles.message}>
        {controller.message}
      </FormMessage>
      {apps === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage apps'} />
      ) : apps.length ? (
        apps.map((app) => (
          <div key={app.id} className={styles.item}>
            <div className={styles.itemHead}>
              <strong>{app.name}</strong>
              <span className={styles.status}>
                {app.clientType} · {app.activeUsers} {app.activeUsers === 1 ? 'user' : 'users'}
              </span>
            </div>
            <p className={styles.meta}>
              Client ID <code>{app.clientId}</code>
              {app.clientSecretPrefix ? (
                <>
                  {' '}
                  · secret <code>{app.clientSecretPrefix}…</code>
                </>
              ) : null}{' '}
              · created {formatDeveloperTimestamp(app.createdAt)}
            </p>
            <details className={styles.appDetails}>
              <summary>Redirect URLs and permissions</summary>
              <ul>
                {app.redirectUris.map((uri) => (
                  <li key={uri}>
                    <code>{uri}</code>
                  </li>
                ))}
              </ul>
              <ScopeChips scopes={app.scopes} />
            </details>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.ghost}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(app.clientId);
                    setCopyStatus(`Copied client ID for ${app.name}.`);
                  } catch {
                    setCopyStatus('Clipboard unavailable. Select and copy the client ID.');
                  }
                }}
              >
                Copy client ID
              </button>
              {app.clientType === 'confidential' ? (
                <button
                  type="button"
                  className={styles.ghost}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: 'Rotate client secret?',
                        description:
                          'The old secret stops working immediately. This cannot be undone.',
                        confirmLabel: 'Rotate secret',
                        destructive: true,
                      })
                    )
                      void controller.rotateSecret(app.id);
                  }}
                >
                  Rotate secret
                </button>
              ) : null}
              <button
                type="button"
                className={styles.danger}
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Delete ${app.name}?`,
                      description:
                        "Every user's connection and token for it stops working. This cannot be undone.",
                      confirmLabel: 'Delete app',
                      destructive: true,
                    })
                  )
                    void controller.removeApp(app.id);
                }}
              >
                Delete app
              </button>
            </div>
          </div>
        ))
      ) : (
        <SettingsLink
          title="No apps registered"
          description="Register a client so other FinApp users can approve access from your app."
        />
      )}
      <span role="status" className={styles.note}>
        {copyStatus}
      </span>
    </SettingsGroup>
  );
}

/** Apps you've authorized to use your account. */
export function ConnectedAppsSection({ live }: { live: boolean }) {
  const confirm = useConfirm();
  const connected = useQuery(api.publicApi.oauthApps.listConnectedApps, live ? {} : 'skip');
  const revoke = useMutation(api.publicApi.oauthApps.revokeConnectedApp);
  const [message, setMessage] = React.useState('');
  return (
    <SettingsGroup
      title="Connected apps"
      description="Review the permissions you granted. Disconnecting an app ends all of its authorizations for your account."
    >
      <FormMessage variant="error" className={styles.message}>
        {message}
      </FormMessage>
      {connected === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to see apps'} />
      ) : connected.length ? (
        connected.map((grant) => (
          <div key={grant.grantId} className={styles.item}>
            <div className={styles.itemHead}>
              <strong>{grant.appName}</strong>
              <button
                type="button"
                className={styles.danger}
                onClick={async () => {
                  const confirmed = await confirm({
                    title: `Disconnect ${grant.appName}?`,
                    description: 'It loses access right away.',
                    confirmLabel: 'Disconnect',
                    destructive: true,
                  });
                  if (!confirmed) return;
                  setMessage('');
                  try {
                    await revoke({ grantId: grant.grantId });
                  } catch (cause) {
                    setMessage(formatDeveloperError(cause, 'Could not disconnect the app'));
                  }
                }}
              >
                Disconnect
              </button>
            </div>
            <p className={styles.meta}>
              Since {formatDeveloperTimestamp(grant.createdAt)} · last used{' '}
              {formatDeveloperTimestamp(grant.lastUsedAt)}
            </p>
            <ScopeChips scopes={grant.scopes} />
          </div>
        ))
      ) : (
        <SettingsLink title="No apps connected" />
      )}
    </SettingsGroup>
  );
}
