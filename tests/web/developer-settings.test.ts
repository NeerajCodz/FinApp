import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIT_KIND_LABELS,
  CLIENT_TYPES,
  EXPIRY_OPTIONS,
  filterScopeGroups,
  formatAuditActor,
  formatDeveloperError,
  formatDeveloperTimestamp,
  formatScopeActionLabel,
  formatWebhookDeliverySummary,
  formatWebhookStatus,
  parseRedirectUris,
  resolveTokenExpiry,
  toggleApiScope,
  useDeveloperAppsController,
  useDeveloperTokensController,
  useDeveloperWebhooksController,
  validateOAuthAppInput,
  validateTokenInput,
  validateWebhookInput,
} from '../../packages/ui/src/finance/developerSettings';

/** Minimal synchronous hook harness for testing headless React controller hooks in Vitest's node environment. */
function mountHook<T>(renderCallback: () => T) {
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  let stateIndex = 0;
  let refIndex = 0;
  let latest!: T;

  const useStateSpy = vi.spyOn(React, 'useState').mockImplementation((initial?: unknown) => {
    const index = stateIndex++;
    if (!(index in states)) {
      states[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      states[index] =
        typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[index]) : next;
    };
    return [states[index], setState] as [unknown, React.Dispatch<React.SetStateAction<unknown>>];
  });
  const useRefSpy = vi.spyOn(React, 'useRef').mockImplementation((initial?: unknown) => {
    const index = refIndex++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index] as React.RefObject<unknown>;
  });

  const render = () => {
    stateIndex = 0;
    refIndex = 0;
    latest = renderCallback();
    return latest;
  };
  render();

  return {
    get current() {
      return latest;
    },
    rerender: render,
    unmount() {
      useStateSpy.mockRestore();
      useRefSpy.mockRestore();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('developerSettings pure helpers', () => {
  it('exposes shared expiry options, client types, and audit kind labels', () => {
    expect(EXPIRY_OPTIONS.map((option) => option.value)).toEqual([
      '7d',
      '30d',
      '90d',
      'custom',
      'never',
    ]);
    expect(CLIENT_TYPES.map((option) => option.value)).toEqual(['confidential', 'public']);
    expect(AUDIT_KIND_LABELS['token.created']).toBe('API key created');
    expect(AUDIT_KIND_LABELS['webhook.disabled']).toBe('Webhook paused');
    expect(AUDIT_KIND_LABELS['app.refresh_reuse_revoked']).toBe('App disconnected (token reuse)');
  });

  it('formats timestamps, errors, webhook status, delivery summaries, audit actors, and scope actions', () => {
    expect(formatDeveloperTimestamp(undefined)).toBe('—');
    expect(formatDeveloperTimestamp(Date.UTC(2026, 4, 15, 10, 30))).not.toBe('—');

    expect(formatDeveloperError(new Error('Uncaught Error: TOO_MANY_TOKENS'), 'Fallback')).toBe(
      'You have reached the maximum number of API tokens. Revoke one first.',
    );
    expect(formatDeveloperError(new Error('Server Error stack trace'), 'Fallback')).toBe(
      'Fallback',
    );

    expect(formatWebhookStatus({ enabled: true })).toEqual({ label: 'Enabled', tone: 'positive' });
    expect(formatWebhookStatus({ enabled: false, disabledReason: 'too_many_failures' })).toEqual({
      label: 'Paused after failures',
      tone: 'danger',
    });
    expect(formatWebhookStatus({ enabled: false, disabledReason: 'endpoint_gone' })).toEqual({
      label: 'Paused (410 Gone)',
      tone: 'danger',
    });
    expect(formatWebhookStatus({ enabled: false })).toEqual({
      label: 'Disabled',
      tone: 'danger',
    });

    expect(
      formatWebhookDeliverySummary({
        status: 'delivered',
        responseStatus: 200,
        durationMs: 142,
      }),
    ).toBe('delivered · HTTP 200 · 142 ms');
    expect(
      formatWebhookDeliverySummary({
        status: 'failed',
        errorCode: 'TIMEOUT',
        durationMs: 0,
      }),
    ).toBe('failed · TIMEOUT · 0 ms');

    expect(formatAuditActor({ label: 'Sync bot', actorType: 'pat' })).toBe('Sync bot (token)');
    expect(formatAuditActor({ label: 'Budgetly', actorType: 'oauth' })).toBe('Budgetly (app)');
    expect(formatAuditActor({ label: 'You', actorType: 'user' })).toBe('You');
    expect(formatAuditActor({ actorType: 'user' })).toBe('—');

    expect(formatScopeActionLabel('accounts:read')).toBe('Read');
    expect(formatScopeActionLabel('accounts:write')).toBe('Write');
    expect(formatScopeActionLabel('webhooks:manage')).toBe('Manage');
  });

  it('toggles API scopes with write-implies-read semantics and filters scope groups by allowed scopes', () => {
    expect(toggleApiScope(['profile:read'], 'accounts:write', true)).toEqual([
      'profile:read',
      'accounts:write',
      'accounts:read',
    ]);
    expect(
      toggleApiScope(['profile:read', 'accounts:read', 'accounts:write'], 'accounts:read', false),
    ).toEqual(['profile:read']);
    expect(toggleApiScope(['accounts:read', 'accounts:write'], 'accounts:write', false)).toEqual([
      'accounts:read',
    ]);

    const allGroups = filterScopeGroups();
    expect(allGroups.length).toBeGreaterThan(5);

    const restricted = filterScopeGroups(['profile:read', 'transactions:read']);
    expect(restricted).toEqual([
      { resource: 'profile', label: 'Profile', scopes: ['profile:read'] },
      { resource: 'transactions', label: 'Transactions', scopes: ['transactions:read'] },
    ]);
  });

  it('normalizes custom token expiry identically for web date strings and mobile timestamps', () => {
    const localMidday = new Date(2026, 6, 20, 12, 34, 56, 789).getTime();
    const expectedEndOfDay = new Date(2026, 6, 20, 23, 59, 59, 0).getTime();

    expect(resolveTokenExpiry('30d')).toEqual({ ok: true, data: { preset: '30d' } });
    expect(resolveTokenExpiry('custom', '2026-07-20')).toEqual({
      ok: true,
      data: { customAt: expectedEndOfDay },
    });
    expect(resolveTokenExpiry('custom', localMidday)).toEqual({
      ok: true,
      data: { customAt: expectedEndOfDay },
    });
    expect(resolveTokenExpiry('custom', '')).toEqual({
      ok: false,
      error: 'Choose a valid expiry date.',
    });
    expect(resolveTokenExpiry('custom', '2026-02-31')).toEqual({
      ok: false,
      error: 'Choose a valid expiry date.',
    });
  });

  it('validates token, webhook, and OAuth app inputs with trimmed values', () => {
    expect(validateTokenInput({ name: '   ', scopes: ['profile:read'], expiry: '30d' })).toEqual({
      ok: false,
      error: 'Add a name and at least one scope.',
    });
    expect(validateTokenInput({ name: 'Sync', scopes: [], expiry: '30d' })).toEqual({
      ok: false,
      error: 'Add a name and at least one scope.',
    });
    expect(
      validateTokenInput({ name: '  Sync  ', scopes: ['profile:read'], expiry: '7d' }),
    ).toEqual({
      ok: true,
      data: { name: 'Sync', scopes: ['profile:read'], expiry: { preset: '7d' } },
    });

    expect(validateWebhookInput({ url: '   ', events: ['transaction.created'] })).toEqual({
      ok: false,
      error: 'Add an endpoint URL and select at least one event.',
    });
    expect(validateWebhookInput({ url: 'https://example.com/hook', events: [] })).toEqual({
      ok: false,
      error: 'Add an endpoint URL and select at least one event.',
    });
    expect(
      validateWebhookInput({
        url: '  https://example.com/hook  ',
        events: ['transaction.created'],
      }),
    ).toEqual({
      ok: true,
      data: { url: 'https://example.com/hook', events: ['transaction.created'] },
    });

    expect(parseRedirectUris('  https://a.test/cb\n\n  http://localhost:3000/cb  ')).toEqual([
      'https://a.test/cb',
      'http://localhost:3000/cb',
    ]);
    expect(
      validateOAuthAppInput({
        name: '   ',
        redirectUris: 'https://a.test/cb',
        scopes: ['profile:read'],
        clientType: 'confidential',
      }),
    ).toEqual({
      ok: false,
      error: 'Add an app name and at least one redirect URI.',
    });
    expect(
      validateOAuthAppInput({
        name: 'My App',
        redirectUris: '   \n  ',
        scopes: ['profile:read'],
        clientType: 'confidential',
      }),
    ).toEqual({
      ok: false,
      error: 'Add an app name and at least one redirect URI.',
    });
    expect(
      validateOAuthAppInput({
        name: '  My App  ',
        description: '  Desc  ',
        logoUrl: '   ',
        homepageUrl: ' https://myapp.test ',
        redirectUris: 'https://myapp.test/cb',
        scopes: ['profile:read'],
        clientType: 'public',
      }),
    ).toEqual({
      ok: true,
      data: {
        name: 'My App',
        description: 'Desc',
        logoUrl: undefined,
        homepageUrl: 'https://myapp.test',
        redirectUris: ['https://myapp.test/cb'],
        scopes: ['profile:read'],
        clientType: 'public',
      },
    });
  });
});

describe('useDeveloperTokensController', () => {
  it('partitions active/inactive tokens, validates input, creates tokens, and handles errors', async () => {
    const createToken = vi.fn().mockResolvedValue({ token: 'fa_pat_secret_123' });
    const regenerateToken = vi
      .fn()
      .mockRejectedValueOnce(new Error('Uncaught Error: TOKEN_REVOKED'))
      .mockResolvedValueOnce({ token: 'fa_pat_rotated_456' });
    const revokeToken = vi.fn().mockResolvedValue(undefined);
    const restrictToken = vi.fn().mockResolvedValue(undefined);

    const tokens = [
      { id: 't1', status: 'active' },
      ...Array.from({ length: 12 }, (_, index) => ({
        id: `old-${index}`,
        status: index % 2 === 0 ? 'revoked' : 'expired',
      })),
    ];

    const hook = mountHook(() =>
      useDeveloperTokensController({
        tokens,
        limit: 15,
        customExpiryMode: 'date-string',
        createToken,
        regenerateToken,
        revokeToken,
        restrictToken,
      }),
    );

    expect(hook.current.active).toHaveLength(1);
    expect(hook.current.inactive).toHaveLength(10);
    expect(hook.current.limit).toBe(15);

    // Invalid empty name blocked before mutation
    const invalidOk = await hook.current.submit();
    hook.rerender();
    expect(invalidOk).toBe(false);
    expect(createToken).not.toHaveBeenCalled();
    expect(hook.current.message).toBe('Add a name and at least one scope.');

    // Valid custom date submission
    hook.current.setCreating(true);
    hook.current.setName('  CLI Token  ');
    hook.current.setExpiry('custom');
    hook.current.setCustomDate('2026-08-10');
    hook.rerender();

    const createdOk = await hook.current.submit();
    hook.rerender();
    expect(createdOk).toBe(true);
    expect(createToken).toHaveBeenCalledWith({
      name: 'CLI Token',
      scopes: ['profile:read'],
      expiry: { customAt: new Date(2026, 7, 10, 23, 59, 59, 0).getTime() },
    });
    expect(hook.current.revealed).toBe('fa_pat_secret_123');
    expect(hook.current.creating).toBe(false);
    expect(hook.current.name).toBe('');
    expect(hook.current.busy).toBe(false);

    // Regenerate error surfaces readable message
    const regenFail = await hook.current.regenerate('t1');
    hook.rerender();
    expect(regenFail).toBe(false);
    expect(hook.current.message).toBe('That API token has already been revoked.');

    // Regenerate success reveals new secret
    const regenOk = await hook.current.regenerate('t1');
    hook.rerender();
    expect(regenOk).toBe(true);
    expect(hook.current.revealed).toBe('fa_pat_rotated_456');

    hook.current.clearRevealed();
    hook.rerender();
    expect(hook.current.revealed).toBeNull();

    hook.current.beginRestriction('t1', ['transactions:write', 'profile:read']);
    hook.rerender();
    expect(hook.current.permissions?.selected).toEqual([
      'profile:read',
      'transactions:read',
      'transactions:write',
    ]);
    hook.current.setSelectedPermissions(['transactions:read']);
    hook.rerender();
    await hook.current.saveRestriction();
    hook.rerender();
    expect(restrictToken).toHaveBeenCalledWith({ tokenId: 't1', scopes: ['transactions:read'] });
    expect(hook.current.permissions).toBeNull();

    await hook.current.revoke('t1');
    expect(revokeToken).toHaveBeenCalledWith({ tokenId: 't1' });
    hook.unmount();
  });
});

describe('useDeveloperWebhooksController', () => {
  it('enforces trimmed URL and event guards, reveals secrets, and surfaces mutation failures', async () => {
    const createEndpoint = vi
      .fn()
      .mockRejectedValueOnce(new Error('Uncaught Error: WEBHOOKS_NOT_CONFIGURED'))
      .mockResolvedValueOnce({ secret: 'whsec_new' });
    const updateEndpoint = vi.fn().mockResolvedValue(undefined);
    const removeEndpoint = vi.fn().mockResolvedValue(undefined);
    const rotateSecret = vi.fn().mockResolvedValue({ secret: 'whsec_rotated' });
    const sendTestEvent = vi.fn().mockResolvedValue(undefined);

    const hook = mountHook(() =>
      useDeveloperWebhooksController({
        endpoints: [{ id: 'ep-1' }],
        createEndpoint,
        updateEndpoint,
        removeEndpoint,
        rotateSecret,
        sendTestEvent,
      }),
    );

    expect(hook.current.canSubmit).toBe(false);

    // Whitespace URL blocked
    hook.current.setUrl('   ');
    hook.rerender();
    expect(hook.current.canSubmit).toBe(false);
    expect(await hook.current.submit()).toBe(false);
    hook.rerender();
    expect(createEndpoint).not.toHaveBeenCalled();
    expect(hook.current.message).toBe('Add an endpoint URL and select at least one event.');

    // Toggle event and submit -> first fails with known error, second succeeds
    hook.current.setUrl('  https://example.com/webhooks  ');
    hook.current.toggleEvent('account.created', true);
    hook.rerender();
    expect(hook.current.canSubmit).toBe(true);

    expect(await hook.current.submit()).toBe(false);
    hook.rerender();
    expect(hook.current.message).toBe('Webhooks are not configured on this server yet.');

    expect(await hook.current.submit()).toBe(true);
    hook.rerender();
    expect(createEndpoint).toHaveBeenLastCalledWith({
      url: 'https://example.com/webhooks',
      events: ['transaction.created', 'account.created'],
    });
    expect(hook.current.revealed).toBe('whsec_new');
    expect(hook.current.url).toBe('');

    await hook.current.rotate('ep-1');
    hook.rerender();
    expect(hook.current.revealed).toBe('whsec_rotated');

    await hook.current.toggleEnabled('ep-1', false);
    expect(updateEndpoint).toHaveBeenCalledWith({ endpointId: 'ep-1', enabled: false });

    await hook.current.sendTest('ep-1');
    expect(sendTestEvent).toHaveBeenCalledWith({ endpointId: 'ep-1' });

    await hook.current.remove('ep-1');
    expect(removeEndpoint).toHaveBeenCalledWith({ endpointId: 'ep-1' });
    hook.unmount();
  });
});

describe('useDeveloperAppsController', () => {
  it('validates trimmed fields, reveals client credentials, rotates secrets, and handles errors', async () => {
    const createApp = vi
      .fn()
      .mockResolvedValueOnce({ clientId: 'cid_1', clientSecret: 'csec_1' })
      .mockRejectedValueOnce(new Error('Uncaught Error: TOO_MANY_APPS'));
    const rotateAppSecret = vi.fn().mockResolvedValue({ clientSecret: 'csec_2' });
    const deleteApp = vi.fn().mockResolvedValue(undefined);

    const hook = mountHook(() =>
      useDeveloperAppsController({
        apps: [{ id: 'app-1' }],
        createApp,
        rotateAppSecret,
        deleteApp,
      }),
    );

    // Whitespace-only name & redirect URIs rejected before mutation
    hook.current.setField('name', '   ');
    hook.current.setField('redirectUris', '   ');
    hook.rerender();
    expect(await hook.current.submit()).toBe(false);
    hook.rerender();
    expect(createApp).not.toHaveBeenCalled();
    expect(hook.current.message).toBe('Add an app name and at least one redirect URI.');

    // Valid registration
    hook.current.setCreating(true);
    hook.current.setField('name', '  Budget Companion  ');
    hook.current.setField('redirectUris', 'https://companion.test/cb\nhttp://localhost:3000/cb');
    hook.rerender();

    expect(await hook.current.submit()).toBe(true);
    hook.rerender();
    expect(createApp).toHaveBeenCalledWith({
      name: 'Budget Companion',
      description: undefined,
      logoUrl: undefined,
      homepageUrl: undefined,
      redirectUris: ['https://companion.test/cb', 'http://localhost:3000/cb'],
      scopes: ['profile:read'],
      clientType: 'confidential',
    });
    expect(hook.current.creating).toBe(false);
    expect(hook.current.revealed).toEqual({
      label: 'Client ID cid_1 — client secret',
      value: 'csec_1',
    });

    // Mutation failure surfaces readable error
    hook.current.setField('name', 'Second App');
    hook.current.setField('redirectUris', 'https://second.test/cb');
    hook.rerender();
    expect(await hook.current.submit()).toBe(false);
    hook.rerender();
    expect(hook.current.message).toBe(
      'You have reached the maximum number of apps. Remove one first.',
    );

    // Rotate secret & delete
    expect(await hook.current.rotateSecret('app-1')).toBe(true);
    hook.rerender();
    expect(hook.current.revealed).toEqual({
      label: 'New client secret',
      value: 'csec_2',
    });

    await hook.current.removeApp('app-1');
    expect(deleteApp).toHaveBeenCalledWith({ appId: 'app-1' });
    hook.unmount();
  });
});
