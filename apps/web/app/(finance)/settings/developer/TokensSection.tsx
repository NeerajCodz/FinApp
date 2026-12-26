'use client';

import * as React from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  EXPIRY_OPTIONS,
  formatDeveloperTimestamp,
  SettingsGroup,
  SettingsLink,
  useDeveloperTokensController,
  type TokenExpiryOption,
} from '@finapp/ui/finance';
import { FormMessage, useConfirm } from '@finapp/ui/web';
import { ScopeChips, ScopePicker, SecretReveal } from './shared';
import styles from './developer.module.css';

export function TokensSection({ live }: { live: boolean }) {
  const confirm = useConfirm();
  const list = useQuery(api.pats.queries.list, live ? {} : 'skip');
  const create = useMutation(api.pats.mutations.create);
  const revoke = useMutation(api.pats.mutations.revoke);
  const regenerate = useMutation(api.pats.mutations.regenerate);
  const restrict = useMutation(api.pats.mutations.restrictScopes);

  const controller = useDeveloperTokensController({
    tokens: list?.tokens,
    limit: list?.limit,
    customExpiryMode: 'date-string',
    createToken: create,
    regenerateToken: regenerate,
    revokeToken: revoke,
    restrictToken: restrict,
  });

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    await controller.submit();
  }

  return (
    <SettingsGroup
      span
      title="API keys"
      description={`For scripts and automations that act as you. Send the key in the Authorization: Bearer header. Up to ${controller.limit} active keys.`}
    >
      {controller.revealed ? (
        <SecretReveal
          label="Your new API key"
          value={controller.revealed}
          onDone={controller.clearRevealed}
        />
      ) : null}
      {controller.creating ? (
        <form className={styles.form} onSubmit={onSubmit}>
          <label className={styles.field}>
            <span>Name</span>
            <input
              value={controller.name}
              maxLength={80}
              placeholder="e.g. Spreadsheet sync"
              onChange={(event) => controller.setName(event.currentTarget.value)}
              required
            />
          </label>
          <label className={styles.field}>
            <span>Expires</span>
            <select
              value={controller.expiry}
              onChange={(event) =>
                controller.setExpiry(event.currentTarget.value as TokenExpiryOption)
              }
            >
              {EXPIRY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {controller.expiry === 'custom' ? (
            <label className={styles.field}>
              <span>Expiry date (up to a year)</span>
              <input
                type="date"
                value={controller.customDate}
                onChange={(event) => controller.setCustomDate(event.currentTarget.value)}
                required
              />
            </label>
          ) : null}
          <div className={styles.field}>
            <span>Permissions</span>
            <ScopePicker value={controller.scopes} onChange={controller.setScopes} />
          </div>
          <div className={styles.row}>
            <button type="submit" className={styles.primary} disabled={controller.busy}>
              {controller.busy ? 'Creating…' : 'Create API key'}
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
              New API key
            </button>
          </div>
        </div>
      )}
      <FormMessage variant="error" className={styles.message}>
        {controller.message}
      </FormMessage>
      {list === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage tokens'} />
      ) : controller.active.length ? (
        controller.active.map((token) => (
          <div key={token.id} className={styles.item}>
            <div className={styles.itemHead}>
              <strong>{token.name}</strong>
              <span className={styles.status} data-tone="positive">
                Active
              </span>
            </div>
            <p className={styles.meta}>
              <code>{token.tokenPrefix}…</code> · created{' '}
              {formatDeveloperTimestamp(token.createdAt)} · expires{' '}
              {token.expiresAt ? formatDeveloperTimestamp(token.expiresAt) : 'never'} · last used{' '}
              {token.lastUsedAt
                ? `${formatDeveloperTimestamp(token.lastUsedAt)}${token.lastUsedIpFingerprint ? ` (from ${token.lastUsedIpFingerprint})` : ''}`
                : 'never'}
            </p>
            <ScopeChips scopes={token.scopes} />
            {controller.permissions?.tokenId === token.id ? (
              <form
                className={styles.permissionEditor}
                onSubmit={(event) => {
                  event.preventDefault();
                  void controller.saveRestriction();
                }}
              >
                <p className={styles.note}>
                  Remove permissions without changing the key. To revoke every permission, revoke
                  the key.
                </p>
                <ScopePicker
                  allowed={controller.permissions.allowed}
                  value={controller.permissions.selected}
                  onChange={controller.setSelectedPermissions}
                />
                <div className={styles.row}>
                  <button
                    className={styles.primary}
                    disabled={controller.busy || !controller.permissions.selected.length}
                  >
                    Save permissions
                  </button>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={controller.busy}
                    onClick={controller.closeRestriction}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : null}
            <div className={styles.row}>
              {controller.permissions?.tokenId !== token.id ? (
                <button
                  type="button"
                  className={styles.ghost}
                  disabled={controller.busy}
                  onClick={() => controller.beginRestriction(token.id, token.scopes)}
                >
                  Reduce permissions
                </button>
              ) : null}
              <button
                type="button"
                className={styles.ghost}
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Regenerate "${token.name}"?`,
                      description:
                        'The current token value stops working immediately. This cannot be undone.',
                      confirmLabel: 'Regenerate token',
                      destructive: true,
                    })
                  )
                    void controller.regenerate(token.id);
                }}
              >
                Rotate key
              </button>
              <button
                type="button"
                className={styles.danger}
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Revoke "${token.name}"?`,
                      description: 'Apps using it lose access immediately. This cannot be undone.',
                      confirmLabel: 'Revoke token',
                      destructive: true,
                    })
                  )
                    void controller.revoke(token.id);
                }}
              >
                Revoke
              </button>
            </div>
          </div>
        ))
      ) : (
        <SettingsLink
          title="No active API keys"
          description="Create a key with only the permissions your integration needs."
        />
      )}
      {controller.inactive.length ? (
        <details className={styles.item}>
          <summary className={styles.meta}>
            Revoked and expired ({controller.inactive.length})
          </summary>
          {controller.inactive.map((token) => (
            <p key={token.id} className={styles.meta}>
              {token.name} · <code>{token.tokenPrefix}…</code> · {token.status}
            </p>
          ))}
        </details>
      ) : null}
    </SettingsGroup>
  );
}
