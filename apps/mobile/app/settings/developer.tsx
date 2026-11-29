import React from 'react';
import { Alert, Linking, Share, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SCOPE_GROUPS, type ApiScope } from '@convex/publicApi/scopes';
import { WEBHOOK_EVENT_TYPES } from '@convex/publicApi/webhookEvents';
import { Check, Square, SquareCheck, Terminal } from 'lucide-react-native';
import {
  DateTimePicker,
  SettingsChips,
  SettingsGroup,
  SettingsHero,
  SettingsLink,
  SettingsScreen,
  SettingsSwitch,
} from '@finapp/ui/finance';
import { Button, Input, Pressable, Text, Textarea, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';

/** Same docs target as web: the docs site when configured, otherwise the repo docs. */
const DOCS_SITE = process.env.EXPO_PUBLIC_DOCS_URL?.trim().replace(/\/$/, '');
const DOCS_URL = DOCS_SITE
  ? `${DOCS_SITE}/developers/overview`
  : 'https://github.com/NeerajCodz/FinApp/blob/main/apps/docs/content/developers/overview.md';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/settings' as never));

const when = (at: number | undefined) =>
  at === undefined
    ? '—'
    : new Date(at).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

/** Readable error from a Convex mutation failure (codes like TOO_MANY_TOKENS). */
function errorText(cause: unknown, fallback: string) {
  const data = (cause as { data?: { message?: string } })?.data;
  if (data?.message) return data.message;
  const code = cause instanceof Error ? /\b([A-Z][A-Z_]{3,})\b/.exec(cause.message)?.[1] : null;
  return code ? `${fallback} (${code.toLowerCase().replace(/_/g, ' ')})` : fallback;
}

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

const capital = (value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

function Block({ children, gap = 10 }: { children: React.ReactNode; gap?: number }) {
  return <View style={{ paddingHorizontal: 12, paddingVertical: 12, gap }}>{children}</View>;
}

function Meta({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <Text selectable style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
      {children}
    </Text>
  );
}

function Message({ text }: { text: string }) {
  const { tokens } = useTheme();
  if (!text) return null;
  return (
    <Text
      accessibilityRole="alert"
      style={{ paddingHorizontal: 12, paddingBottom: 8, color: tokens.expense, fontSize: 13 }}
    >
      {text}
    </Text>
  );
}

function FieldLabel({ children }: { children: string }) {
  const { tokens } = useTheme();
  return (
    <Text style={{ color: tokens.foregroundMuted, fontSize: 12, fontWeight: '600' }}>
      {children}
    </Text>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
}

function Status({ label, tone }: { label: string; tone?: 'positive' | 'danger' }) {
  const { tokens } = useTheme();
  const color =
    tone === 'positive'
      ? tokens.positive
      : tone === 'danger'
        ? tokens.expense
        : tokens.foregroundMuted;
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: `${color}22`,
      }}
    >
      <Text style={{ color, fontSize: 11, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

function ItemHead({ title, trailing }: { title: string; trailing?: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text
        numberOfLines={2}
        style={{ flex: 1, color: tokens.foreground, fontSize: 15, fontWeight: '600' }}
      >
        {title}
      </Text>
      {trailing}
    </View>
  );
}

function ScopeChips({ scopes }: { scopes: readonly string[] }) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {scopes.map((scope) => (
        <View
          key={scope}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 8,
            backgroundColor: tokens.surfaceSubtle,
          }}
        >
          <Text style={{ color: tokens.foregroundMuted, fontSize: 11, fontFamily: 'monospace' }}>
            {scope}
          </Text>
        </View>
      ))}
    </View>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
  mono,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  mono?: boolean;
}) {
  const { tokens } = useTheme();
  const Icon = checked ? SquareCheck : Square;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={() => onChange(!checked)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}
    >
      <Icon size={18} color={checked ? tokens.primary : tokens.foregroundMuted} />
      <Text
        style={{
          color: tokens.foreground,
          fontSize: 13,
          fontFamily: mono ? 'monospace' : undefined,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Read/write checkboxes per resource. Write implies read, so checking write checks read. */
function ScopePicker({
  value,
  onChange,
}: {
  value: ApiScope[];
  onChange: (next: ApiScope[]) => void;
}) {
  const { tokens } = useTheme();
  const toggle = (scope: ApiScope, on: boolean) => {
    const next = new Set(value);
    if (on) {
      next.add(scope);
      if (scope.endsWith(':write')) next.add(scope.replace(':write', ':read') as ApiScope);
    } else {
      next.delete(scope);
      if (scope.endsWith(':read')) next.delete(scope.replace(':read', ':write') as ApiScope);
    }
    onChange([...next]);
  };
  return (
    <View style={{ gap: 8 }}>
      {SCOPE_GROUPS.map((group) => (
        <View
          key={group.resource}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            padding: 10,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
          }}
        >
          <Text style={{ minWidth: 96, color: tokens.foreground, fontWeight: '600' }}>
            {group.label}
          </Text>
          {group.scopes.map((scope) => {
            const kind = scope.split(':')[1]!;
            return (
              <CheckRow
                key={scope}
                label={kind === 'manage' ? 'Manage' : capital(kind)}
                checked={value.includes(scope)}
                onChange={(on) => toggle(scope, on)}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Shows a secret exactly once with a share/copy action. */
function SecretReveal({
  label,
  value,
  onDone,
}: {
  label: string;
  value: string;
  onDone: () => void;
}) {
  const { tokens } = useTheme();
  const [shared, setShared] = React.useState(false);
  return (
    <View
      accessibilityRole="alert"
      style={{
        margin: 8,
        padding: 12,
        gap: 8,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: `${tokens.primary}66`,
        backgroundColor: `${tokens.primary}14`,
      }}
    >
      <Text style={{ color: tokens.foreground, fontWeight: '600' }}>{label}</Text>
      <Text selectable style={{ color: tokens.foreground, fontSize: 13, fontFamily: 'monospace' }}>
        {value}
      </Text>
      <Meta>Copy it now. It is shown only once and FinApp stores only a hash of it.</Meta>
      <Row>
        <Button
          size="sm"
          onPress={() =>
            void Share.share({ message: value })
              .then(() => setShared(true))
              .catch(() => undefined)
          }
        >
          {shared ? <Check size={16} color={tokens.primaryForeground} /> : null}
          <Text
            style={{
              marginLeft: shared ? 6 : 0,
              color: tokens.primaryForeground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 13,
            }}
          >
            {shared ? 'Copied' : 'Copy'}
          </Text>
        </Button>
        <Button size="sm" variant="outline" onPress={onDone}>
          Done
        </Button>
      </Row>
    </View>
  );
}

type Expiry = 'never' | '7d' | '30d' | '90d' | 'custom';
const EXPIRY_OPTIONS: readonly { value: Expiry; label: string }[] = [
  { value: '7d', label: 'In 7 days' },
  { value: '30d', label: 'In 30 days' },
  { value: '90d', label: 'In 90 days' },
  { value: 'custom', label: 'On a date…' },
  { value: 'never', label: 'Never' },
];

function TokensSection({ live }: { live: boolean }) {
  const list = useQuery(api.pats.queries.list, live ? {} : 'skip');
  const create = useMutation(api.pats.mutations.create);
  const revoke = useMutation(api.pats.mutations.revoke);
  const regenerate = useMutation(api.pats.mutations.regenerate);
  const [creating, setCreating] = React.useState(false);
  const [name, setName] = React.useState('');
  const [scopes, setScopes] = React.useState<ApiScope[]>(['profile:read']);
  const [expiry, setExpiry] = React.useState<Expiry>('30d');
  const [customAt, setCustomAt] = React.useState(() => Date.now() + 30 * 86_400_000);
  const [revealed, setRevealed] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [showInactive, setShowInactive] = React.useState(false);

  const active = list?.tokens.filter((token) => token.status === 'active') ?? [];
  const inactive = list?.tokens.filter((token) => token.status !== 'active').slice(0, 10) ?? [];

  async function submit() {
    if (!name.trim() || !scopes.length) return setMessage('Add a name and at least one scope.');
    setBusy(true);
    setMessage('');
    try {
      const endOfDay = new Date(customAt);
      endOfDay.setHours(23, 59, 59, 0);
      const result = await create({
        name,
        scopes,
        expiry: expiry === 'custom' ? { customAt: endOfDay.getTime() } : { preset: expiry },
      });
      setRevealed(result.token);
      setCreating(false);
      setName('');
      setScopes(['profile:read']);
    } catch (cause) {
      setMessage(errorText(cause, 'Could not create the token'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsGroup
      title="Personal access tokens"
      description={`Use a token as "Authorization: Bearer fa_pat_…" to call the API as yourself. Up to ${list?.limit ?? 25} active tokens.`}
    >
      {revealed ? (
        <SecretReveal label="Your new token" value={revealed} onDone={() => setRevealed(null)} />
      ) : null}
      {creating ? (
        <Block gap={12}>
          <View style={{ gap: 6 }}>
            <FieldLabel>Name</FieldLabel>
            <Input
              value={name}
              maxLength={80}
              placeholder="e.g. Spreadsheet sync"
              onChangeText={setName}
              accessibilityLabel="Token name"
            />
          </View>
          <View style={{ marginHorizontal: -12 }}>
            <SettingsChips
              title="Expires"
              value={expiry}
              options={EXPIRY_OPTIONS}
              onChange={setExpiry}
            />
          </View>
          {expiry === 'custom' ? (
            <View style={{ gap: 6 }}>
              <FieldLabel>Expiry date (up to a year)</FieldLabel>
              <DateTimePicker value={customAt} onChange={setCustomAt} />
            </View>
          ) : null}
          <View style={{ gap: 6 }}>
            <FieldLabel>Scopes</FieldLabel>
            <ScopePicker value={scopes} onChange={setScopes} />
          </View>
          <Row>
            <Button size="sm" disabled={busy} onPress={() => void submit()}>
              {busy ? 'Creating…' : 'Create token'}
            </Button>
            <Button size="sm" variant="outline" onPress={() => setCreating(false)}>
              Cancel
            </Button>
          </Row>
        </Block>
      ) : (
        <Block>
          <Row>
            <Button size="sm" disabled={!live} onPress={() => setCreating(true)}>
              New token
            </Button>
          </Row>
        </Block>
      )}
      {message ? <Message text={message} /> : null}
      {list === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage tokens'} />
      ) : active.length ? (
        active.map((token) => (
          <Block key={token.id} gap={8}>
            <ItemHead title={token.name} trailing={<Status label="Active" tone="positive" />} />
            <Meta>
              {token.tokenPrefix}… · created {when(token.createdAt)} · expires{' '}
              {token.expiresAt ? when(token.expiresAt) : 'never'} · last used{' '}
              {token.lastUsedAt
                ? `${when(token.lastUsedAt)}${token.lastUsedIpFingerprint ? ` (from ${token.lastUsedIpFingerprint})` : ''}`
                : 'never'}
            </Meta>
            <ScopeChips scopes={token.scopes} />
            <Row>
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  confirm(
                    `Regenerate "${token.name}"?`,
                    'The current value stops working.',
                    'Regenerate',
                    async () => {
                      try {
                        setRevealed((await regenerate({ tokenId: token.id })).token);
                      } catch (cause) {
                        setMessage(errorText(cause, 'Could not regenerate the token'));
                      }
                    },
                  )
                }
              >
                Regenerate
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onPress={() =>
                  confirm(
                    `Revoke "${token.name}"?`,
                    'Apps using it lose access now.',
                    'Revoke',
                    () => void revoke({ tokenId: token.id }),
                  )
                }
              >
                Revoke
              </Button>
            </Row>
          </Block>
        ))
      ) : (
        <SettingsLink title="No active tokens" description="Create one to start using the API." />
      )}
      {inactive.length ? (
        <Block gap={6}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showInactive }}
            onPress={() => setShowInactive((open) => !open)}
          >
            <Meta>
              {showInactive ? '▾' : '▸'} Revoked and expired ({inactive.length})
            </Meta>
          </Pressable>
          {showInactive
            ? inactive.map((token) => (
                <Meta key={token.id}>
                  {token.name} · {token.tokenPrefix}… · {token.status}
                </Meta>
              ))
            : null}
        </Block>
      ) : null}
    </SettingsGroup>
  );
}

/** Apps you've authorized to use your account. */
function ConnectedAppsSection({ live }: { live: boolean }) {
  const connected = useQuery(api.publicApi.oauthApps.listConnectedApps, live ? {} : 'skip');
  const revoke = useMutation(api.publicApi.oauthApps.revokeConnectedApp);
  return (
    <SettingsGroup
      title="Connected apps"
      description="Third-party apps you allowed to use your FinApp through the API"
    >
      {connected === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to see apps'} />
      ) : connected.length ? (
        connected.map((grant) => (
          <Block key={grant.grantId} gap={8}>
            <ItemHead
              title={grant.appName}
              trailing={
                <Button
                  size="sm"
                  variant="destructive"
                  onPress={() =>
                    confirm(
                      `Disconnect ${grant.appName}?`,
                      'It loses access right away.',
                      'Disconnect',
                      () => void revoke({ grantId: grant.grantId }),
                    )
                  }
                >
                  Disconnect
                </Button>
              }
            />
            <Meta>
              Since {when(grant.createdAt)} · last used {when(grant.lastUsedAt)}
            </Meta>
            <ScopeChips scopes={grant.scopes} />
          </Block>
        ))
      ) : (
        <SettingsLink title="No apps connected" />
      )}
    </SettingsGroup>
  );
}

function WebhooksSection({ live }: { live: boolean }) {
  const endpoints = useQuery(api.publicApi.webhooks.listMine, live ? {} : 'skip');
  const create = useMutation(api.publicApi.webhooks.create);
  const update = useMutation(api.publicApi.webhooks.update);
  const remove = useMutation(api.publicApi.webhooks.remove);
  const rotate = useMutation(api.publicApi.webhooks.rotateSecret);
  const sendTest = useMutation(api.publicApi.webhooks.sendTest);
  const [creating, setCreating] = React.useState(false);
  const [url, setUrl] = React.useState('');
  const [events, setEvents] = React.useState<string[]>(['transaction.created']);
  const [revealed, setRevealed] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState('');
  const [openDeliveries, setOpenDeliveries] = React.useState<string | null>(null);

  async function submit() {
    setMessage('');
    try {
      const endpoint = await create({ url, events });
      setRevealed(endpoint.secret);
      setCreating(false);
      setUrl('');
    } catch (cause) {
      setMessage(errorText(cause, 'Could not add the endpoint'));
    }
  }

  return (
    <SettingsGroup
      title="Webhooks"
      description="FinApp POSTs signed JSON events to your HTTPS endpoint. Failed deliveries are retried with backoff; endpoints are paused after repeated failures."
    >
      {revealed ? (
        <SecretReveal label="Signing secret" value={revealed} onDone={() => setRevealed(null)} />
      ) : null}
      {creating ? (
        <Block gap={12}>
          <View style={{ gap: 6 }}>
            <FieldLabel>Endpoint URL (public HTTPS)</FieldLabel>
            <Input
              value={url}
              placeholder="https://example.com/finapp/webhooks"
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel="Endpoint URL"
            />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Events</FieldLabel>
            {WEBHOOK_EVENT_TYPES.map((type) => (
              <CheckRow
                key={type}
                mono
                label={type}
                checked={events.includes(type)}
                onChange={(on) =>
                  setEvents((current) =>
                    on ? [...current, type] : current.filter((value) => value !== type),
                  )
                }
              />
            ))}
          </View>
          <Row>
            <Button
              size="sm"
              disabled={!events.length || !url.trim()}
              onPress={() => void submit()}
            >
              Add endpoint
            </Button>
            <Button size="sm" variant="outline" onPress={() => setCreating(false)}>
              Cancel
            </Button>
          </Row>
        </Block>
      ) : (
        <Block>
          <Row>
            <Button size="sm" disabled={!live} onPress={() => setCreating(true)}>
              Add endpoint
            </Button>
          </Row>
        </Block>
      )}
      {message ? <Message text={message} /> : null}
      {endpoints === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage webhooks'} />
      ) : endpoints.length ? (
        endpoints.map((endpoint) => (
          <Block key={endpoint.id} gap={8}>
            <ItemHead
              title={endpoint.url}
              trailing={
                <Status
                  tone={endpoint.enabled ? 'positive' : 'danger'}
                  label={
                    endpoint.enabled
                      ? 'Enabled'
                      : endpoint.disabledReason === 'too_many_failures'
                        ? 'Paused after failures'
                        : endpoint.disabledReason === 'endpoint_gone'
                          ? 'Paused (410 Gone)'
                          : 'Disabled'
                  }
                />
              }
            />
            <Meta>
              Secret {endpoint.secretPrefix}…
              {endpoint.appName ? ` · created by ${endpoint.appName}` : ''} · added{' '}
              {when(endpoint.createdAt)}
              {endpoint.consecutiveFailures
                ? ` · ${endpoint.consecutiveFailures} failed deliveries in a row`
                : ''}
            </Meta>
            <ScopeChips scopes={endpoint.events} />
            <View style={{ marginHorizontal: -12 }}>
              <SettingsSwitch
                title="Deliver events"
                description="Turning it back on resets the failure count."
                checked={endpoint.enabled}
                onChange={(enabled) => void update({ endpointId: endpoint.id, enabled })}
              />
            </View>
            <Row>
              <Button
                size="sm"
                variant="outline"
                onPress={() => void sendTest({ endpointId: endpoint.id })}
              >
                Send test event
              </Button>
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  confirm(
                    'Rotate the signing secret?',
                    'The old secret keeps working for 24 hours.',
                    'Rotate',
                    async () => {
                      try {
                        setRevealed((await rotate({ endpointId: endpoint.id })).secret);
                      } catch (cause) {
                        setMessage(errorText(cause, 'Could not rotate the secret'));
                      }
                    },
                  )
                }
              >
                Rotate secret
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onPress={() =>
                  confirm(
                    'Delete this endpoint?',
                    'FinApp stops sending events to it.',
                    'Delete',
                    () => void remove({ endpointId: endpoint.id }),
                  )
                }
              >
                Delete
              </Button>
            </Row>
            {endpoint.deliveries.length ? (
              <View style={{ gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: openDeliveries === endpoint.id }}
                  onPress={() =>
                    setOpenDeliveries((open) => (open === endpoint.id ? null : endpoint.id))
                  }
                >
                  <Meta>{openDeliveries === endpoint.id ? '▾' : '▸'} Recent deliveries</Meta>
                </Pressable>
                {openDeliveries === endpoint.id
                  ? endpoint.deliveries.map((delivery) => (
                      <Meta key={delivery.id}>
                        {delivery.eventType} · attempt {delivery.attempt} · {delivery.status}
                        {delivery.responseStatus ? ` · HTTP ${delivery.responseStatus}` : ''}
                        {delivery.errorCode ? ` · ${delivery.errorCode}` : ''}
                        {delivery.durationMs !== undefined
                          ? ` · ${delivery.durationMs} ms`
                          : ''} · {when(delivery.createdAt)}
                      </Meta>
                    ))
                  : null}
              </View>
            ) : null}
          </Block>
        ))
      ) : (
        <SettingsLink title="No webhook endpoints" />
      )}
    </SettingsGroup>
  );
}

const CLIENT_TYPES = [
  { value: 'confidential', label: 'Confidential (server-side, has a secret)' },
  { value: 'public', label: 'Public (mobile or single-page app, PKCE only)' },
] as const;

/** OAuth apps you build (developer side). */
function AppsSection({ live }: { live: boolean }) {
  const apps = useQuery(api.publicApi.oauthApps.listMyApps, live ? {} : 'skip');
  const createApp = useMutation(api.publicApi.oauthApps.createApp);
  const rotate = useMutation(api.publicApi.oauthApps.rotateAppSecret);
  const remove = useMutation(api.publicApi.oauthApps.deleteApp);
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({
    name: '',
    description: '',
    logoUrl: '',
    homepageUrl: '',
    redirectUris: '',
    clientType: 'confidential' as 'confidential' | 'public',
  });
  const [scopes, setScopes] = React.useState<ApiScope[]>(['profile:read']);
  const [revealed, setRevealed] = React.useState<{ label: string; value: string } | null>(null);
  const [message, setMessage] = React.useState('');
  const set = (key: Exclude<keyof typeof form, 'clientType'>) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function submit() {
    setMessage('');
    if (!form.name.trim() || !form.redirectUris.trim())
      return setMessage('Add an app name and at least one redirect URI.');
    try {
      const app = await createApp({
        name: form.name,
        description: form.description || undefined,
        logoUrl: form.logoUrl || undefined,
        homepageUrl: form.homepageUrl || undefined,
        redirectUris: form.redirectUris.split(/\s+/).filter(Boolean),
        scopes,
        clientType: form.clientType,
      });
      setCreating(false);
      setRevealed({
        label: `Client ID ${app.clientId}${app.clientSecret ? ' — client secret' : ''}`,
        value: app.clientSecret ?? app.clientId,
      });
    } catch (cause) {
      setMessage(errorText(cause, 'Could not register the app'));
    }
  }

  const urlProps = { autoCapitalize: 'none', autoCorrect: false, keyboardType: 'url' } as const;

  return (
    <SettingsGroup
      title="Your OAuth apps"
      description="Let other people connect their FinApp to your app with OAuth 2.1 (authorization code + PKCE). You get a client id and, for server-side apps, a secret."
    >
      {revealed ? (
        <SecretReveal
          label={revealed.label}
          value={revealed.value}
          onDone={() => setRevealed(null)}
        />
      ) : null}
      {creating ? (
        <Block gap={12}>
          <View style={{ gap: 6 }}>
            <FieldLabel>App name</FieldLabel>
            <Input value={form.name} maxLength={80} onChangeText={set('name')} />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Description (shown on the consent screen)</FieldLabel>
            <Textarea value={form.description} maxLength={300} onChangeText={set('description')} />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Logo URL (https)</FieldLabel>
            <Input value={form.logoUrl} onChangeText={set('logoUrl')} {...urlProps} />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Website (https)</FieldLabel>
            <Input value={form.homepageUrl} onChangeText={set('homepageUrl')} {...urlProps} />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>
              Redirect URIs (one per line; https, or http://localhost for development)
            </FieldLabel>
            <Textarea
              value={form.redirectUris}
              onChangeText={set('redirectUris')}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Client type</FieldLabel>
            {CLIENT_TYPES.map((option) => (
              <CheckRow
                key={option.value}
                label={option.label}
                checked={form.clientType === option.value}
                onChange={() => setForm((current) => ({ ...current, clientType: option.value }))}
              />
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Maximum scopes the app may request</FieldLabel>
            <ScopePicker value={scopes} onChange={setScopes} />
          </View>
          <Row>
            <Button size="sm" onPress={() => void submit()}>
              Register app
            </Button>
            <Button size="sm" variant="outline" onPress={() => setCreating(false)}>
              Cancel
            </Button>
          </Row>
        </Block>
      ) : (
        <Block>
          <Row>
            <Button size="sm" disabled={!live} onPress={() => setCreating(true)}>
              Register an app
            </Button>
          </Row>
        </Block>
      )}
      {message ? <Message text={message} /> : null}
      {apps === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage apps'} />
      ) : apps.length ? (
        apps.map((app) => (
          <Block key={app.id} gap={8}>
            <ItemHead
              title={app.name}
              trailing={
                <Status
                  label={`${app.clientType} · ${app.activeUsers} ${app.activeUsers === 1 ? 'user' : 'users'}`}
                />
              }
            />
            <Meta>
              Client ID {app.clientId}
              {app.clientSecretPrefix ? ` · secret ${app.clientSecretPrefix}…` : ''} · created{' '}
              {when(app.createdAt)}
            </Meta>
            <Meta>Redirects: {app.redirectUris.join(', ')}</Meta>
            <ScopeChips scopes={app.scopes} />
            <Row>
              {app.clientType === 'confidential' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() =>
                    confirm(
                      'Rotate the client secret?',
                      'The old one stops working.',
                      'Rotate',
                      async () => {
                        try {
                          const result = await rotate({ appId: app.id });
                          setRevealed({ label: 'New client secret', value: result.clientSecret });
                        } catch (cause) {
                          setMessage(errorText(cause, 'Could not rotate the secret'));
                        }
                      },
                    )
                  }
                >
                  Rotate secret
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="destructive"
                onPress={() =>
                  confirm(
                    `Delete ${app.name}?`,
                    "Every user's connection and token for it stops working.",
                    'Delete app',
                    () => void remove({ appId: app.id }),
                  )
                }
              >
                Delete app
              </Button>
            </Row>
          </Block>
        ))
      ) : (
        <SettingsLink title="No apps registered" />
      )}
    </SettingsGroup>
  );
}

const KIND_LABEL: Record<string, string> = {
  'api.request': 'API request',
  'api.rate_limited': 'Rate limited',
  'token.created': 'Token created',
  'token.regenerated': 'Token regenerated',
  'token.revoked': 'Token revoked',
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

function ActivitySection({ live }: { live: boolean }) {
  const { tokens } = useTheme();
  const events = useQuery(api.publicApi.audit.list, live ? { limit: 50 } : 'skip');
  return (
    <SettingsGroup
      title="Activity"
      description="Token, app and webhook usage from the last 30 days. Only metadata is kept: no request bodies, tokens or IP addresses."
    >
      {events === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to see activity'} />
      ) : events.length ? (
        events.map((event) => (
          <Block key={event.id} gap={3}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text
                numberOfLines={1}
                style={{ flex: 1, color: tokens.foreground, fontSize: 14, fontWeight: '600' }}
              >
                {KIND_LABEL[event.kind] ?? event.kind}
              </Text>
              <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
                {when(event.createdAt)}
              </Text>
            </View>
            <Meta>
              {event.label ?? '—'}
              {event.actorType !== 'user'
                ? ` (${event.actorType === 'pat' ? 'token' : 'app'})`
                : ''}
              {event.method ? ` · ${event.method} ${event.route}` : ''}
              {event.status ? ` · ${event.status}` : ''}
              {event.ipFingerprint ? ` · ${event.ipFingerprint}` : ''}
            </Meta>
          </Block>
        ))
      ) : (
        <SettingsLink title="No activity yet" />
      )}
    </SettingsGroup>
  );
}

/** Settings → API & developer: tokens, OAuth apps, connected apps, webhooks and API activity. */
export default function DeveloperSettingsScreen() {
  const { tokens } = useTheme();
  const { userId, isConnected } = useLocalSync();
  const live = Boolean(userId && isConnected);
  return (
    <SettingsScreen
      title="API & developer"
      subtitle="Connect your own tools and apps to FinApp"
      onBack={back}
    >
      <SettingsHero
        icon={<Terminal size={24} color={tokens.primary} />}
        title="The FinApp API"
        description="A REST API at /api/v1 with scoped tokens, OAuth for third-party apps and signed webhooks. Every request runs the same checks as the app."
        action={
          <Button size="sm" onPress={() => void Linking.openURL(DOCS_URL).catch(() => undefined)}>
            Read the docs
          </Button>
        }
      />
      <TokensSection live={live} />
      <ConnectedAppsSection live={live} />
      <WebhooksSection live={live} />
      <AppsSection live={live} />
      <ActivitySection live={live} />
    </SettingsScreen>
  );
}
