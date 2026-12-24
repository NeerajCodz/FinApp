import React from 'react';
import {
  DEFAULT_WEBHOOK_EVENTS,
  formatDeveloperError,
  validateWebhookInput,
  type CreateDeveloperWebhookArgs,
} from './helpers';

export type DeveloperWebhookRecord<TId = string> = {
  id: TId;
};

export type UseDeveloperWebhooksControllerOptions<
  TEndpoint extends DeveloperWebhookRecord<TId>,
  TId = TEndpoint['id'],
> = {
  endpoints: readonly TEndpoint[] | undefined;
  createEndpoint: (args: CreateDeveloperWebhookArgs) => Promise<{ secret: string }>;
  updateEndpoint: (args: { endpointId: TId; enabled: boolean }) => Promise<unknown>;
  removeEndpoint: (args: { endpointId: TId }) => Promise<unknown>;
  rotateSecret: (args: { endpointId: TId }) => Promise<{ secret: string }>;
  sendTestEvent: (args: { endpointId: TId }) => Promise<unknown>;
};

export function useDeveloperWebhooksController<
  TEndpoint extends DeveloperWebhookRecord<TId>,
  TId = TEndpoint['id'],
>({
  endpoints,
  createEndpoint,
  updateEndpoint,
  removeEndpoint,
  rotateSecret,
  sendTestEvent,
}: UseDeveloperWebhooksControllerOptions<TEndpoint, TId>) {
  const [creating, setCreating] = React.useState(false);
  const [url, setUrl] = React.useState('');
  const [events, setEvents] = React.useState<string[]>(() => [...DEFAULT_WEBHOOK_EVENTS]);
  const [revealed, setRevealed] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const submitLock = React.useRef(false);

  const canSubmit = Boolean(url.trim() && events.length > 0 && !busy);

  function toggleEvent(eventType: string, enabled: boolean) {
    setEvents((current) =>
      enabled
        ? current.includes(eventType)
          ? current
          : [...current, eventType]
        : current.filter((value) => value !== eventType),
    );
  }

  async function submit(): Promise<boolean> {
    if (submitLock.current) return false;
    const validated = validateWebhookInput({ url, events });
    if (!validated.ok) {
      setMessage(validated.error);
      return false;
    }

    submitLock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const endpoint = await createEndpoint(validated.data);
      setRevealed(endpoint.secret);
      setCreating(false);
      setUrl('');
      setEvents([...DEFAULT_WEBHOOK_EVENTS]);
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not add the endpoint'));
      return false;
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  async function toggleEnabled(endpointId: TId, enabled: boolean): Promise<boolean> {
    setMessage('');
    try {
      await updateEndpoint({ endpointId, enabled });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not update the endpoint'));
      return false;
    }
  }

  async function sendTest(endpointId: TId): Promise<boolean> {
    setMessage('');
    try {
      await sendTestEvent({ endpointId });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not send a test event'));
      return false;
    }
  }

  async function rotate(endpointId: TId): Promise<boolean> {
    setMessage('');
    try {
      const result = await rotateSecret({ endpointId });
      setRevealed(result.secret);
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not rotate the secret'));
      return false;
    }
  }

  async function remove(endpointId: TId): Promise<boolean> {
    setMessage('');
    try {
      await removeEndpoint({ endpointId });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not delete the endpoint'));
      return false;
    }
  }

  return {
    endpoints,
    creating,
    setCreating,
    url,
    setUrl,
    events,
    setEvents,
    toggleEvent,
    revealed,
    clearRevealed: () => setRevealed(null),
    message,
    clearMessage: () => setMessage(''),
    busy,
    canSubmit,
    submit,
    toggleEnabled,
    sendTest,
    rotate,
    remove,
  };
}
