import { hasScope, SCOPE_GROUPS, type ApiScope } from '@convex/publicApi/scopes';
import { describeSyncError } from '../syncErrors';

export type TokenExpiryPreset = 'never' | '7d' | '30d' | '90d';
export type TokenExpiryOption = TokenExpiryPreset | 'custom';

export type TokenExpiryPayload = { preset: TokenExpiryPreset } | { customAt: number };

export const EXPIRY_OPTIONS: readonly { value: TokenExpiryOption; label: string }[] = [
  { value: '7d', label: 'In 7 days' },
  { value: '30d', label: 'In 30 days' },
  { value: '90d', label: 'In 90 days' },
  { value: 'custom', label: 'On a date…' },
  { value: 'never', label: 'Never' },
];

export type OAuthClientType = 'confidential' | 'public';

export const CLIENT_TYPES: readonly { value: OAuthClientType; label: string }[] = [
  { value: 'confidential', label: 'Confidential (server-side, has a secret)' },
  { value: 'public', label: 'Public (mobile or single-page app, PKCE only)' },
];

export const AUDIT_KIND_LABELS: Readonly<Record<string, string>> = {
  'api.request': 'API request',
  'api.rate_limited': 'Rate limited',
  'token.created': 'API key created',
  'token.regenerated': 'API key rotated',
  'token.revoked': 'API key revoked',
  'token.scopes_restricted': 'API key permissions reduced',
  'app.created': 'App registered',
  'app.deleted': 'App deleted',
  'app.secret_rotated': 'App secret rotated',
  'app.authorized': 'App connected',
  'app.revoked': 'App disconnected',
  'app.refresh_reuse_revoked': 'App disconnected (token reuse)',
  'webhook.created': 'Webhook added',
  'webhook.deleted': 'Webhook deleted',
  'webhook.secret_rotated': 'Webhook secret rotated',
  'webhook.disabled': 'Webhook paused',
};

export type ScopeGroup = {
  resource: string;
  label: string;
  scopes: ApiScope[];
};

export type DeveloperValidationResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type CreateDeveloperTokenInput = {
  name: string;
  scopes: readonly ApiScope[];
  expiry: TokenExpiryOption;
  customValue?: string | number | Date | null;
};

export type CreateDeveloperTokenArgs = {
  name: string;
  scopes: ApiScope[];
  expiry: TokenExpiryPayload;
};

export type CreateDeveloperWebhookInput = {
  url: string;
  events: readonly string[];
};

export type CreateDeveloperWebhookArgs = {
  url: string;
  events: string[];
};

export type OAuthAppFormState = {
  name: string;
  description: string;
  logoUrl: string;
  homepageUrl: string;
  redirectUris: string;
  clientType: OAuthClientType;
};

export type CreateDeveloperAppInput = {
  name: string;
  description?: string;
  logoUrl?: string;
  homepageUrl?: string;
  redirectUris: string;
  scopes: readonly ApiScope[];
  clientType: OAuthClientType;
};

export type CreateDeveloperAppArgs = {
  name: string;
  description?: string;
  logoUrl?: string;
  homepageUrl?: string;
  redirectUris: string[];
  scopes: ApiScope[];
  clientType: OAuthClientType;
};

export type WebhookStatusBadge = {
  label: string;
  tone: 'positive' | 'danger';
};

export type WebhookStatusSource = {
  enabled: boolean;
  disabledReason?: string | null;
};

export type WebhookDeliverySummarySource = {
  status: string;
  responseStatus?: number | null;
  errorCode?: string | null;
  durationMs?: number | null;
};

export type AuditActorSource = {
  label?: string | null;
  actorType: string;
};

export const DEVELOPER_SECTIONS = [
  { value: 'keys', label: 'API keys' },
  { value: 'apps', label: 'OAuth apps' },
  { value: 'connections', label: 'Connected apps' },
  { value: 'webhooks', label: 'Webhooks' },
  { value: 'activity', label: 'Activity' },
] as const;

export type DeveloperSection = (typeof DEVELOPER_SECTIONS)[number]['value'];

export const DEFAULT_DEVELOPER_SCOPES: readonly ApiScope[] = ['profile:read'];
export const DEFAULT_WEBHOOK_EVENTS: readonly string[] = ['transaction.created'];

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Formats a Unix millisecond timestamp for developer settings lists and audit rows. */
export function formatDeveloperTimestamp(at: number | undefined): string {
  return at === undefined
    ? '—'
    : new Date(at).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
}

/** Readable error from a Convex mutation failure (codes like TOO_MANY_TOKENS). */
export function formatDeveloperError(cause: unknown, fallback: string): string {
  return describeSyncError(cause, fallback);
}

/** Status badge label and semantic tone for a webhook endpoint. */
export function formatWebhookStatus(endpoint: WebhookStatusSource): WebhookStatusBadge {
  if (endpoint.enabled) {
    return { label: 'Enabled', tone: 'positive' };
  }
  if (endpoint.disabledReason === 'too_many_failures') {
    return { label: 'Paused after failures', tone: 'danger' };
  }
  if (endpoint.disabledReason === 'endpoint_gone') {
    return { label: 'Paused (410 Gone)', tone: 'danger' };
  }
  return { label: 'Disabled', tone: 'danger' };
}

/** Compact single-line result summary for a webhook delivery attempt. */
export function formatWebhookDeliverySummary(delivery: WebhookDeliverySummarySource): string {
  const parts = [delivery.status];
  if (delivery.responseStatus) {
    parts.push(`HTTP ${delivery.responseStatus}`);
  }
  if (delivery.errorCode) {
    parts.push(delivery.errorCode);
  }
  if (delivery.durationMs !== undefined && delivery.durationMs !== null) {
    parts.push(`${delivery.durationMs} ms`);
  }
  return parts.join(' · ');
}

/** Formats the actor column/subtitle for a developer audit log entry. */
export function formatAuditActor(event: AuditActorSource): string {
  const base = event.label ?? '—';
  if (event.actorType === 'user') return base;
  return `${base} (${event.actorType === 'pat' ? 'token' : 'app'})`;
}

/** Formats the action portion of a scope (e.g. `accounts:write` → `Write`, `webhooks:manage` → `Manage`). */
export function formatScopeActionLabel(scope: string): string {
  const action = scope.split(':')[1] ?? '';
  if (!action) return scope;
  if (action === 'manage') return 'Manage';
  return `${action.charAt(0).toUpperCase()}${action.slice(1)}`;
}

/**
 * Toggles a single API scope. Checking a `:write` scope automatically enables the matching `:read`
 * scope; unchecking a `:read` scope automatically clears the matching `:write` scope.
 */
export function toggleApiScope(
  current: readonly ApiScope[],
  scope: ApiScope,
  enabled: boolean,
): ApiScope[] {
  const next = new Set<ApiScope>(current);
  if (enabled) {
    next.add(scope);
    if (scope.endsWith(':write')) {
      next.add(scope.replace(':write', ':read') as ApiScope);
    }
  } else {
    next.delete(scope);
    if (scope.endsWith(':read')) {
      next.delete(scope.replace(':read', ':write') as ApiScope);
    }
  }
  return [...next];
}

/**
 * Returns scope groups filtered to an optional list of allowed scopes, omitting any group that has
 * no remaining scopes.
 */
export function filterScopeGroups(allowed?: readonly string[]): ScopeGroup[] {
  if (!allowed) {
    return SCOPE_GROUPS.map((group) => ({ ...group, scopes: [...group.scopes] }));
  }
  return SCOPE_GROUPS.map((group) => ({
    ...group,
    scopes: group.scopes.filter((scope) => hasScope(allowed, scope)),
  })).filter((group) => group.scopes.length > 0);
}

/**
 * Resolves a token expiry selection into the Convex mutation payload. Custom dates (whether
 * provided as a `YYYY-MM-DD` date string on web or a millisecond timestamp / `Date` on mobile) are
 * normalized to local end-of-day (`23:59:59.000`).
 */
export function resolveTokenExpiry(
  expiry: TokenExpiryOption,
  customValue?: string | number | Date | null,
): DeveloperValidationResult<TokenExpiryPayload> {
  if (expiry !== 'custom') {
    return { ok: true, data: { preset: expiry } };
  }

  let endOfDay: Date | null = null;
  if (typeof customValue === 'string') {
    const trimmed = customValue.trim();
    if (!trimmed) {
      return { ok: false, error: 'Choose a valid expiry date.' };
    }
    const dateOnly = DATE_ONLY_PATTERN.exec(trimmed);
    if (dateOnly) {
      const year = Number(dateOnly[1]);
      const month = Number(dateOnly[2]);
      const day = Number(dateOnly[3]);
      const candidate = new Date(year, month - 1, day, 23, 59, 59, 0);
      if (
        candidate.getFullYear() === year &&
        candidate.getMonth() === month - 1 &&
        candidate.getDate() === day
      ) {
        endOfDay = candidate;
      }
    } else {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) {
        parsed.setHours(23, 59, 59, 0);
        endOfDay = parsed;
      }
    }
  } else if (typeof customValue === 'number') {
    if (Number.isFinite(customValue)) {
      const candidate = new Date(customValue);
      candidate.setHours(23, 59, 59, 0);
      endOfDay = candidate;
    }
  } else if (customValue instanceof Date) {
    if (!Number.isNaN(customValue.getTime())) {
      const candidate = new Date(customValue.getTime());
      candidate.setHours(23, 59, 59, 0);
      endOfDay = candidate;
    }
  }

  if (!endOfDay || Number.isNaN(endOfDay.getTime())) {
    return { ok: false, error: 'Choose a valid expiry date.' };
  }
  return { ok: true, data: { customAt: endOfDay.getTime() } };
}

/** Validates personal access token form input before calling the create mutation. */
export function validateTokenInput(
  input: CreateDeveloperTokenInput,
): DeveloperValidationResult<CreateDeveloperTokenArgs> {
  const name = input.name.trim();
  if (!name || !input.scopes.length) {
    return { ok: false, error: 'Add a name and at least one scope.' };
  }
  const resolved = resolveTokenExpiry(input.expiry, input.customValue);
  if (!resolved.ok) {
    return resolved;
  }
  return {
    ok: true,
    data: {
      name,
      scopes: [...input.scopes],
      expiry: resolved.data,
    },
  };
}

/** Validates webhook endpoint form input before calling the create mutation. */
export function validateWebhookInput(
  input: CreateDeveloperWebhookInput,
): DeveloperValidationResult<CreateDeveloperWebhookArgs> {
  const url = input.url.trim();
  if (!url || !input.events.length) {
    return { ok: false, error: 'Add an endpoint URL and select at least one event.' };
  }
  return {
    ok: true,
    data: {
      url,
      events: [...input.events],
    },
  };
}

/** Splits whitespace- or newline-delimited redirect URIs into a trimmed non-empty list. */
export function parseRedirectUris(raw: string): string[] {
  return raw
    .split(/\s+/)
    .map((uri) => uri.trim())
    .filter(Boolean);
}

/** Validates OAuth app registration form input before calling the create mutation. */
export function validateOAuthAppInput(
  input: CreateDeveloperAppInput,
): DeveloperValidationResult<CreateDeveloperAppArgs> {
  const name = input.name.trim();
  const redirectUris = parseRedirectUris(input.redirectUris);
  if (!name || !redirectUris.length) {
    return { ok: false, error: 'Add an app name and at least one redirect URI.' };
  }
  if (!input.scopes.length) {
    return { ok: false, error: 'Select at least one scope.' };
  }
  return {
    ok: true,
    data: {
      name,
      description: input.description?.trim() || undefined,
      logoUrl: input.logoUrl?.trim() || undefined,
      homepageUrl: input.homepageUrl?.trim() || undefined,
      redirectUris,
      scopes: [...input.scopes],
      clientType: input.clientType,
    },
  };
}
