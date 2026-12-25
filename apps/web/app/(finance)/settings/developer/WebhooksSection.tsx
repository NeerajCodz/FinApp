'use client';

import * as React from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { WEBHOOK_EVENT_TYPES } from '@convex/publicApi/webhookEvents';
import {
  formatDeveloperTimestamp,
  formatWebhookDeliverySummary,
  formatWebhookStatus,
  SettingsGroup,
  SettingsLink,
  SettingsSwitch,
  useDeveloperWebhooksController,
} from '@finapp/ui/finance';
import {
  AccessibleTable,
  FormMessage,
  TableHead,
  TableHeaderCell,
  useConfirm,
} from '@finapp/ui/web';
import { ScopeChips, SecretReveal } from './shared';
import styles from './developer.module.css';

export function WebhooksSection({ live }: { live: boolean }) {
  const confirm = useConfirm();
  const endpoints = useQuery(api.publicApi.webhooks.listMine, live ? {} : 'skip');
  const create = useMutation(api.publicApi.webhooks.create);
  const update = useMutation(api.publicApi.webhooks.update);
  const remove = useMutation(api.publicApi.webhooks.remove);
  const rotate = useMutation(api.publicApi.webhooks.rotateSecret);
  const sendTest = useMutation(api.publicApi.webhooks.sendTest);

  const controller = useDeveloperWebhooksController({
    endpoints,
    createEndpoint: create,
    updateEndpoint: update,
    removeEndpoint: remove,
    rotateSecret: rotate,
    sendTestEvent: sendTest,
  });

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    await controller.submit();
  }

  return (
    <SettingsGroup
      span
      title="Webhooks"
      description="FinApp POSTs signed JSON events to your HTTPS endpoint. Failed deliveries are retried with backoff; endpoints are paused after repeated failures."
    >
      {controller.revealed ? (
        <SecretReveal
          label="Signing secret"
          value={controller.revealed}
          onDone={controller.clearRevealed}
        />
      ) : null}
      {controller.creating ? (
        <form className={styles.form} onSubmit={onSubmit}>
          <label className={styles.field}>
            <span>Endpoint URL (public HTTPS)</span>
            <input
              type="url"
              value={controller.url}
              placeholder="https://example.com/finapp/webhooks"
              onChange={(event) => controller.setUrl(event.currentTarget.value)}
              required
            />
          </label>
          <div className={styles.field}>
            <span>Events</span>
            <div className={styles.scopes}>
              {WEBHOOK_EVENT_TYPES.map((type) => (
                <label key={type} className={styles.scope}>
                  <span className={styles.row}>
                    <input
                      type="checkbox"
                      checked={controller.events.includes(type)}
                      onChange={(event) =>
                        controller.toggleEvent(type, event.currentTarget.checked)
                      }
                    />
                    <code>{type}</code>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className={styles.row}>
            <button type="submit" className={styles.primary} disabled={!controller.canSubmit}>
              Add endpoint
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
              Add endpoint
            </button>
          </div>
        </div>
      )}
      <FormMessage variant="error" className={styles.message}>
        {controller.message}
      </FormMessage>
      {endpoints === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage webhooks'} />
      ) : endpoints.length ? (
        endpoints.map((endpoint) => {
          const status = formatWebhookStatus(endpoint);
          return (
            <div key={endpoint.id} className={styles.item}>
              <div className={styles.itemHead}>
                <strong>{endpoint.url}</strong>
                <span className={styles.status} data-tone={status.tone}>
                  {status.label}
                </span>
              </div>
              <p className={styles.meta}>
                Secret <code>{endpoint.secretPrefix}…</code>
                {endpoint.appName ? ` · created by ${endpoint.appName}` : ''} · added{' '}
                {formatDeveloperTimestamp(endpoint.createdAt)}
                {endpoint.consecutiveFailures
                  ? ` · ${endpoint.consecutiveFailures} failed deliveries in a row`
                  : ''}
              </p>
              <ScopeChips scopes={endpoint.events} />
              <SettingsSwitch
                title="Deliver events"
                description="Turning it back on resets the failure count."
                checked={endpoint.enabled}
                onChange={(enabled) => void controller.toggleEnabled(endpoint.id, enabled)}
              />
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.ghost}
                  onClick={() => void controller.sendTest(endpoint.id)}
                >
                  Send test event
                </button>
                <button
                  type="button"
                  className={styles.ghost}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: 'Rotate signing secret?',
                        description:
                          'The old secret keeps working for 24 hours before expiring permanently.',
                        confirmLabel: 'Rotate secret',
                        destructive: true,
                      })
                    )
                      void controller.rotate(endpoint.id);
                  }}
                >
                  Rotate secret
                </button>
                <button
                  type="button"
                  className={styles.danger}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: 'Delete this endpoint?',
                        description:
                          'Webhook deliveries to this endpoint will stop permanently. This cannot be undone.',
                        confirmLabel: 'Delete endpoint',
                        destructive: true,
                      })
                    )
                      void controller.remove(endpoint.id);
                  }}
                >
                  Delete
                </button>
              </div>
              {endpoint.deliveries.length ? (
                <details>
                  <summary className={styles.meta}>Recent deliveries</summary>
                  <AccessibleTable
                    caption={`Recent deliveries for ${endpoint.url}`}
                    captionHidden
                    wrapperClassName={styles.tableWrap}
                    className={styles.table}
                  >
                    <TableHead>
                      <tr>
                        <TableHeaderCell>Event</TableHeaderCell>
                        <TableHeaderCell>Attempt</TableHeaderCell>
                        <TableHeaderCell>Result</TableHeaderCell>
                        <TableHeaderCell>When</TableHeaderCell>
                      </tr>
                    </TableHead>
                    <tbody>
                      {endpoint.deliveries.map((delivery) => (
                        <tr key={delivery.id}>
                          <td>
                            <code>{delivery.eventType}</code>
                          </td>
                          <td>{delivery.attempt}</td>
                          <td>{formatWebhookDeliverySummary(delivery)}</td>
                          <td>{formatDeveloperTimestamp(delivery.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </AccessibleTable>
                </details>
              ) : null}
            </div>
          );
        })
      ) : (
        <SettingsLink title="No webhook endpoints" />
      )}
    </SettingsGroup>
  );
}
