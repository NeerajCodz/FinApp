import React from 'react';
import { Alert, Linking, Share, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { SCOPE_DESCRIPTIONS, type ApiScope } from '@convex/publicApi/scopes';
import { WEBHOOK_EVENT_TYPES } from '@convex/publicApi/webhookEvents';
import { Square, SquareCheck, Terminal } from 'lucide-react-native';
import {
  AUDIT_KIND_LABELS,
  CLIENT_TYPES,
  DateTimePicker,
  DEVELOPER_SECTIONS,
  type DeveloperSection,
  EXPIRY_OPTIONS,
  filterScopeGroups,
  formatAuditActor,
  formatDeveloperTimestamp,
  formatDeveloperError,
  formatScopeActionLabel,
  formatWebhookDeliverySummary,
  formatWebhookStatus,
  SettingsChips,
  SettingsGroup,
  SettingsHero,
  SettingsLink,
  SettingsScreen,
  SettingsSwitch,
  toggleApiScope,
  useDeveloperAppsController,
  useDeveloperTokensController,
  useDeveloperWebhooksController,
} from '@finapp/ui/finance';
import { Button, Input, Pressable, Text, Textarea, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';

/** Same docs target as web: the docs site when configured, otherwise the repo docs. */
const DOCS_SITE = process.env.EXPO_PUBLIC_DOCS_URL?.trim().replace(/\/$/, '');
const DOCS_URL = DOCS_SITE
  ? `${DOCS_SITE}/developers/overview`
  : 'https://github.com/NeerajCodz/FinApp/blob/main/apps/docs/content/developers/overview.md';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/settings' as never));

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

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
  description,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  mono?: boolean;
  description?: string;
}) {
  const { tokens } = useTheme();
  const Icon = checked ? SquareCheck : Square;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={() => onChange(!checked)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 6,
        minHeight: 48,
      }}
    >
      <Icon size={18} color={checked ? tokens.primary : tokens.foregroundMuted} />
      <View style={{ flex: 1 }}>
        <Text
          style={{
            color: tokens.foreground,
            fontSize: 13,
            fontFamily: mono ? 'monospace' : undefined,
          }}
        >
          {label}
        </Text>
        {description ? <Meta>{description}</Meta> : null}
      </View>
    </Pressable>
  );
}

/** Read/write checkboxes per resource. Write implies read, so checking write checks read. */
function ScopePicker({
  value,
  onChange,
  allowed,
}: {
  value: ApiScope[];
  onChange: (next: ApiScope[]) => void;
  allowed?: readonly string[];
}) {
  const { tokens } = useTheme();
  const groups = filterScopeGroups(allowed);
  return (
    <View style={{ gap: 8 }}>
      <Meta>{value.length} selected · Write includes read.</Meta>
      {groups.map((group) => (
        <View
          key={group.resource}
          style={{
            borderBottomWidth: 1,
            borderBottomColor: tokens.borderSubtle,
            paddingBottom: 6,
          }}
        >
          <Text style={{ color: tokens.foreground, fontWeight: '600' }}>{group.label}</Text>
          {group.scopes.map((scope) => (
            <CheckRow
              key={scope}
              label={`${group.label}: ${formatScopeActionLabel(scope)}`}
              description={SCOPE_DESCRIPTIONS[scope]}
              checked={value.includes(scope)}
              onChange={(on) => onChange(toggleApiScope(value, scope, on))}
            />
          ))}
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
  const [shareError, setShareError] = React.useState('');
  return (
    <View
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
          onPress={() => {
            setShareError('');
            void Share.share({ message: value }).catch(() =>
              setShareError('Select and copy the value above.'),
            );
          }}
        >
          Share secret
        </Button>
        <Button size="sm" variant="outline" onPress={onDone}>
          Done
        </Button>
      </Row>
      <Message text={shareError} />
    </View>
  );
}

function TokensSection({ live }: { live: boolean }) {
  const list = useQuery(api.pats.queries.list, live ? {} : 'skip');
  const create = useMutation(api.pats.mutations.create);
  const revoke = useMutation(api.pats.mutations.revoke);
  const regenerate = useMutation(api.pats.mutations.regenerate);
  const restrict = useMutation(api.pats.mutations.restrictScopes);
  const [showInactive, setShowInactive] = React.useState(false);

  const controller = useDeveloperTokensController({
    tokens: list?.tokens,
    limit: list?.limit,
    customExpiryMode: 'timestamp',
    createToken: create,
    regenerateToken: regenerate,
    revokeToken: revoke,
    restrictToken: restrict,
  });

  return (
    <SettingsGroup
      title="API keys"
      description={`For integrations that act as you. Send the key in the Authorization: Bearer header. Up to ${controller.limit} active keys.`}
    >
      {controller.revealed ? (
        <SecretReveal
          label="Your new API key"
          value={controller.revealed}
          onDone={controller.clearRevealed}
        />
      ) : null}
      {controller.creating ? (
        <Block gap={12}>
          <View style={{ gap: 6 }}>
            <FieldLabel>Name</FieldLabel>
            <Input
              value={controller.name}
              maxLength={80}
              placeholder="e.g. Spreadsheet sync"
              onChangeText={controller.setName}
              accessibilityLabel="Token name"
            />
          </View>
          <View style={{ marginHorizontal: -12 }}>
            <SettingsChips
              title="Expires"
              value={controller.expiry}
              options={EXPIRY_OPTIONS}
              onChange={controller.setExpiry}
            />
          </View>
          {controller.expiry === 'custom' ? (
            <View style={{ gap: 6 }}>
              <FieldLabel>Expiry date (up to a year)</FieldLabel>
              <DateTimePicker value={controller.customAt} onChange={controller.setCustomAt} />
            </View>
          ) : null}
          <View style={{ gap: 6 }}>
            <FieldLabel>Permissions</FieldLabel>
            <ScopePicker value={controller.scopes} onChange={controller.setScopes} />
          </View>
          <Row>
            <Button size="sm" disabled={controller.busy} onPress={() => void controller.submit()}>
              {controller.busy ? 'Creating…' : 'Create API key'}
            </Button>
            <Button size="sm" variant="outline" onPress={() => controller.setCreating(false)}>
              Cancel
            </Button>
          </Row>
        </Block>
      ) : (
        <Block>
          <Row>
            <Button size="sm" disabled={!live} onPress={() => controller.setCreating(true)}>
              New API key
            </Button>
          </Row>
        </Block>
      )}
      {controller.message ? <Message text={controller.message} /> : null}
      {list === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage tokens'} />
      ) : controller.active.length ? (
        controller.active.map((token) => (
          <Block key={token.id} gap={8}>
            <ItemHead title={token.name} trailing={<Status label="Active" tone="positive" />} />
            <Meta>
              {token.tokenPrefix}… · created {formatDeveloperTimestamp(token.createdAt)} · expires{' '}
              {token.expiresAt ? formatDeveloperTimestamp(token.expiresAt) : 'never'} · last used{' '}
              {token.lastUsedAt
                ? `${formatDeveloperTimestamp(token.lastUsedAt)}${token.lastUsedIpFingerprint ? ` (from ${token.lastUsedIpFingerprint})` : ''}`
                : 'never'}
            </Meta>
            <ScopeChips scopes={token.scopes} />
            {controller.permissions?.tokenId === token.id ? (
              <View style={{ gap: 8 }}>
                <Meta>
                  Remove permissions without changing the key. To remove all access, revoke the key.
                </Meta>
                <ScopePicker
                  allowed={controller.permissions.allowed}
                  value={controller.permissions.selected}
                  onChange={controller.setSelectedPermissions}
                />
                <Row>
                  <Button
                    size="sm"
                    disabled={controller.busy || !controller.permissions.selected.length}
                    onPress={() => void controller.saveRestriction()}
                  >
                    Save permissions
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={controller.busy}
                    onPress={controller.closeRestriction}
                  >
                    Cancel
                  </Button>
                </Row>
              </View>
            ) : null}
            <Row>
              {controller.permissions?.tokenId !== token.id ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={controller.busy}
                  onPress={() => controller.beginRestriction(token.id, token.scopes)}
                >
                  Reduce permissions
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  confirm(
                    `Regenerate "${token.name}"?`,
                    'The current value stops working.',
                    'Regenerate',
                    () => void controller.regenerate(token.id),
                  )
                }
              >
                Rotate key
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onPress={() =>
                  confirm(
                    `Revoke "${token.name}"?`,
                    'Apps using it lose access now.',
                    'Revoke',
                    () => void controller.revoke(token.id),
                  )
                }
              >
                Revoke
              </Button>
            </Row>
          </Block>
        ))
      ) : (
        <SettingsLink
          title="No active API keys"
          description="Create a key with only the permissions your integration needs."
        />
      )}
      {controller.inactive.length ? (
        <Block gap={6}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showInactive }}
            onPress={() => setShowInactive((open) => !open)}
          >
            <Meta>
              {showInactive ? '▾' : '▸'} Revoked and expired ({controller.inactive.length})
            </Meta>
          </Pressable>
          {showInactive
            ? controller.inactive.map((token) => (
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
  const [message, setMessage] = React.useState('');
  return (
    <SettingsGroup
      title="Connected apps"
      description="Review the data each connected app can access."
    >
      <Message text={message} />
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
                      () => {
                        setMessage('');
                        void revoke({ grantId: grant.grantId }).catch((cause) =>
                          setMessage(formatDeveloperError(cause, 'Could not disconnect the app')),
                        );
                      },
                    )
                  }
                >
                  Disconnect
                </Button>
              }
            />
            <Meta>
              Since {formatDeveloperTimestamp(grant.createdAt)} · last used{' '}
              {formatDeveloperTimestamp(grant.lastUsedAt)}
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
  const [openDeliveries, setOpenDeliveries] = React.useState<string | null>(null);

  const controller = useDeveloperWebhooksController({
    endpoints,
    createEndpoint: create,
    updateEndpoint: update,
    removeEndpoint: remove,
    rotateSecret: rotate,
    sendTestEvent: sendTest,
  });

  return (
    <SettingsGroup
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
        <Block gap={12}>
          <View style={{ gap: 6 }}>
            <FieldLabel>Endpoint URL (public HTTPS)</FieldLabel>
            <Input
              value={controller.url}
              placeholder="https://example.com/finapp/webhooks"
              onChangeText={controller.setUrl}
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
                checked={controller.events.includes(type)}
                onChange={(on) => controller.toggleEvent(type, on)}
              />
            ))}
          </View>
          <Row>
            <Button
              size="sm"
              disabled={!controller.canSubmit}
              onPress={() => void controller.submit()}
            >
              Add endpoint
            </Button>
            <Button size="sm" variant="outline" onPress={() => controller.setCreating(false)}>
              Cancel
            </Button>
          </Row>
        </Block>
      ) : (
        <Block>
          <Row>
            <Button size="sm" disabled={!live} onPress={() => controller.setCreating(true)}>
              Add endpoint
            </Button>
          </Row>
        </Block>
      )}
      {controller.message ? <Message text={controller.message} /> : null}
      {endpoints === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to manage webhooks'} />
      ) : endpoints.length ? (
        endpoints.map((endpoint) => {
          const status = formatWebhookStatus(endpoint);
          return (
            <Block key={endpoint.id} gap={8}>
              <ItemHead
                title={endpoint.url}
                trailing={<Status tone={status.tone} label={status.label} />}
              />
              <Meta>
                Secret {endpoint.secretPrefix}…
                {endpoint.appName ? ` · created by ${endpoint.appName}` : ''} · added{' '}
                {formatDeveloperTimestamp(endpoint.createdAt)}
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
                  onChange={(enabled) => void controller.toggleEnabled(endpoint.id, enabled)}
                />
              </View>
              <Row>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => void controller.sendTest(endpoint.id)}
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
                      () => void controller.rotate(endpoint.id),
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
                      () => void controller.remove(endpoint.id),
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
                          {delivery.eventType} · attempt {delivery.attempt} ·{' '}
                          {formatWebhookDeliverySummary(delivery)} ·{' '}
                          {formatDeveloperTimestamp(delivery.createdAt)}
                        </Meta>
                      ))
                    : null}
                </View>
              ) : null}
            </Block>
          );
        })
      ) : (
        <SettingsLink title="No webhook endpoints" />
      )}
    </SettingsGroup>
  );
}

/** OAuth apps you build (developer side). */
function AppsSection({ live }: { live: boolean }) {
  const apps = useQuery(api.publicApi.oauthApps.listMyApps, live ? {} : 'skip');
  const createApp = useMutation(api.publicApi.oauthApps.createApp);
  const rotate = useMutation(api.publicApi.oauthApps.rotateAppSecret);
  const remove = useMutation(api.publicApi.oauthApps.deleteApp);

  const controller = useDeveloperAppsController({
    apps,
    createApp,
    rotateAppSecret: rotate,
    deleteApp: remove,
  });

  const setText = (key: Exclude<keyof typeof controller.form, 'clientType'>) => (value: string) =>
    controller.setField(key, value);

  const urlProps = { autoCapitalize: 'none', autoCorrect: false, keyboardType: 'url' } as const;

  return (
    <SettingsGroup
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
        <Block gap={12}>
          <View style={{ gap: 6 }}>
            <FieldLabel>App name</FieldLabel>
            <Input value={controller.form.name} maxLength={80} onChangeText={setText('name')} />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Description (shown on the consent screen)</FieldLabel>
            <Textarea
              value={controller.form.description}
              maxLength={300}
              onChangeText={setText('description')}
            />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Logo URL (https)</FieldLabel>
            <Input
              value={controller.form.logoUrl}
              onChangeText={setText('logoUrl')}
              {...urlProps}
            />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Website (https)</FieldLabel>
            <Input
              value={controller.form.homepageUrl}
              onChangeText={setText('homepageUrl')}
              {...urlProps}
            />
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>
              Redirect URIs (one per line; https, or http://localhost for development)
            </FieldLabel>
            <Textarea
              value={controller.form.redirectUris}
              onChangeText={setText('redirectUris')}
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
                checked={controller.form.clientType === option.value}
                onChange={() => controller.setField('clientType', option.value)}
              />
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <FieldLabel>Maximum scopes the app may request</FieldLabel>
            <ScopePicker value={controller.scopes} onChange={controller.setScopes} />
          </View>
          <Row>
            <Button size="sm" disabled={controller.busy} onPress={() => void controller.submit()}>
              Register app
            </Button>
            <Button size="sm" variant="outline" onPress={() => controller.setCreating(false)}>
              Cancel
            </Button>
          </Row>
        </Block>
      ) : (
        <Block>
          <Row>
            <Button size="sm" disabled={!live} onPress={() => controller.setCreating(true)}>
              Register an app
            </Button>
          </Row>
        </Block>
      )}
      {controller.message ? <Message text={controller.message} /> : null}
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
              {formatDeveloperTimestamp(app.createdAt)}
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
                      () => void controller.rotateSecret(app.id),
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
                    () => void controller.removeApp(app.id),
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
                {AUDIT_KIND_LABELS[event.kind] ?? event.kind}
              </Text>
              <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
                {formatDeveloperTimestamp(event.createdAt)}
              </Text>
            </View>
            <Meta>
              {formatAuditActor(event)}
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
  const [section, setSection] = React.useState<DeveloperSection>('keys');
  const live = Boolean(userId && isConnected);
  return (
    <SettingsScreen
      title="API & developer"
      subtitle="Choose what your integrations can do."
      onBack={back}
    >
      <SettingsHero
        icon={<Terminal size={24} color={tokens.primary} />}
        title="REST /api/v1"
        description="API keys, OAuth connections and webhooks."
        action={
          <Button size="sm" onPress={() => void Linking.openURL(DOCS_URL).catch(() => undefined)}>
            Read the docs
          </Button>
        }
      />
      <Row>
        {DEVELOPER_SECTIONS.map(({ value, label }) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: section === value }}
            onPress={() => setSection(value)}
            style={{
              minHeight: 48,
              justifyContent: 'center',
              paddingHorizontal: 12,
              borderRadius: 8,
              backgroundColor: section === value ? tokens.surfaceSubtle : 'transparent',
              borderWidth: 1,
              borderColor: section === value ? tokens.primary : tokens.borderSubtle,
            }}
          >
            <Text style={{ color: tokens.foreground, fontWeight: '600' }}>{label}</Text>
          </Pressable>
        ))}
      </Row>
      <View style={{ display: section === 'keys' ? 'flex' : 'none' }}>
        <TokensSection live={live && section === 'keys'} />
      </View>
      <View style={{ display: section === 'apps' ? 'flex' : 'none' }}>
        <AppsSection live={live && section === 'apps'} />
      </View>
      <View style={{ display: section === 'connections' ? 'flex' : 'none' }}>
        <ConnectedAppsSection live={live && section === 'connections'} />
      </View>
      <View style={{ display: section === 'webhooks' ? 'flex' : 'none' }}>
        <WebhooksSection live={live && section === 'webhooks'} />
      </View>
      <View style={{ display: section === 'activity' ? 'flex' : 'none' }}>
        <ActivitySection live={live && section === 'activity'} />
      </View>
    </SettingsScreen>
  );
}
