import React from 'react';
import { Alert, Linking, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ExternalLink,
  Eye,
  KeySquare,
  PlugZap,
  Power,
  ShieldAlert,
  SlidersHorizontal,
  Unplug,
} from 'lucide-react-native';
import {
  SettingsGroup,
  SettingsHero,
  SettingsItem,
  SettingsLink,
  SettingsScreen,
  SettingsSwitch,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { Typography, useTheme } from '@finapp/ui/native';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import {
  formatTokenEndpointAuthMethod,
  getMcpDashboardUrl,
  getMcpServerUrl,
} from '../../../../../packages/mcp/src/appOrigin';
import {
  MOBILE_MCP_DESTRUCTIVE_TOOL_NAMES,
  MOBILE_MCP_TOOL_CATALOG,
} from '../../../../../packages/mcp/src/mobileCatalog';
import {
  createScopeUpdateState,
  queueScopeUpdate,
  syncScopeUpdateFromServer,
} from '../../../../../packages/mcp/src/scopeUpdates';
import type { ScopeUpdateState } from '../../../../../packages/mcp/src/scopeUpdates';

const back = () => (router.canGoBack() ? router.back() : router.navigate('/settings/ai' as never));
const SCOPES: Record<string, string> = {
  'finapp:read': 'Read',
  'finapp:write:finance': 'Money',
  'finapp:write:social': 'Social',
  'finapp:write:groups': 'Groups',
  'finapp:write:personal': 'Personal',
};
const when = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const DOMAIN_LABEL: Record<string, string> = {
  finance: 'Money',
  groups: 'Groups',
  social: 'Social',
  personal: 'Personal',
};

export default function McpConnectionsScreen() {
  const { userId, isConnected } = useLocalSync();
  const live = Boolean(userId && isConnected);
  const { tokens } = useTheme();
  const tone = useSettingsToneColor();
  const grants = useQuery(api.mcpOAuth.listGrants, live ? { limit: 100 } : 'skip');
  const clients = useQuery(api.mcpOAuth.listMyClients, live ? {} : 'skip');
  const revoke = useMutation(api.mcpOAuth.revokeGrant);
  const removeClient = useMutation(api.mcpOAuth.deleteMyClient);
  const stored = useQuery(api.mcpOAuth.getSettings, live ? {} : 'skip');
  const updateSettings = useMutation(api.mcpOAuth.updateSettings);
  const updateScopes = useMutation(api.mcpOAuth.updateGrantScopes);
  const scopeUpdates = React.useRef(new Map<string, ScopeUpdateState>());
  const [settings, setSettings] = React.useState(stored);
  const [open, setOpen] = React.useState<string | null>(null);
  const [toolSearch, setToolSearch] = React.useState('');
  const [showToolDetails, setShowToolDetails] = React.useState(false);
  const [showCredentialDetails, setShowCredentialDetails] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [savingSettings, setSavingSettings] = React.useState(false);
  const mcpServerUrl = getMcpServerUrl(process.env.EXPO_PUBLIC_APP_URL);
  const mcpDashboardUrl = getMcpDashboardUrl(process.env.EXPO_PUBLIC_APP_URL);
  React.useEffect(() => {
    if (stored) setSettings(stored);
  }, [stored]);
  React.useEffect(() => {
    for (const grant of grants ?? []) {
      const update = scopeUpdates.current.get(String(grant.id));
      if (update) syncScopeUpdateFromServer(update, grant.scopes);
    }
  }, [grants]);
  const save = async (patch: {
    enabled?: boolean;
    readOnly?: boolean;
    allowDestructive?: boolean;
    blockedTools?: string[];
  }) => {
    if (!settings || savingSettings) return;
    const previous = settings;
    setMessage('');
    setSavingSettings(true);
    setSettings({ ...settings, ...patch });
    try {
      await updateSettings(patch);
    } catch {
      setSettings(previous);
      setMessage('Could not save MCP settings. Try again.');
    } finally {
      setSavingSettings(false);
    }
  };
  const blocked = new Set(settings?.blockedTools ?? []);
  const visibleTools = MOBILE_MCP_TOOL_CATALOG.filter(
    (tool) =>
      !toolSearch.trim() ||
      `${tool.title} ${tool.name}`.toLowerCase().includes(toolSearch.trim().toLowerCase()),
  );
  const toggleTool = (name: string, allowed: boolean) => {
    const next = new Set(blocked);
    if (allowed) next.delete(name);
    else next.add(name);
    void save({ blockedTools: [...next] });
  };
  const active = grants?.filter((grant) => grant.revokedAt === undefined) ?? [];
  return (
    <SettingsScreen
      title="MCP connections"
      subtitle="AI apps that can use your Finapp, and exactly what they’re allowed to do"
      onBack={back}
    >
      <SettingsHero
        icon={<PlugZap size={22} color={tokens.primary} />}
        title={`${active.length} active ${active.length === 1 ? 'connection' : 'connections'}`}
        description={`Connect ChatGPT, Claude or any MCP client to ${mcpServerUrl}. Changes here apply on the app’s next request.`}
      />
      <SettingsGroup title="Access control">
        <SettingsSwitch
          icon={<Power size={19} color={tone('primary')} />}
          tone="primary"
          title="Allow AI apps"
          description="Turn off to block every connected app at once without disconnecting them."
          checked={settings?.enabled ?? true}
          disabled={!live || !settings || savingSettings}
          onChange={(enabled) => void save({ enabled })}
        />
        <SettingsSwitch
          icon={<Eye size={19} color={tone('info')} />}
          tone="info"
          title="Read-only mode"
          description="Apps can look but not change anything."
          checked={settings?.readOnly ?? false}
          disabled={!live || !settings?.enabled || savingSettings}
          onChange={(readOnly) => void save({ readOnly })}
        />
        <SettingsSwitch
          icon={<ShieldAlert size={19} color={tone('warning')} />}
          tone="warning"
          title="Allow deletes"
          description="Delete, remove and archive tools. They always need your confirmation in the app."
          checked={settings?.allowDestructive ?? true}
          disabled={!live || !settings?.enabled || settings?.readOnly || savingSettings}
          onChange={(allowDestructive) => void save({ allowDestructive })}
        />
        <SettingsItem
          icon={<SlidersHorizontal size={19} color={tone()} />}
          title="Individual tool access"
          description={`${settings?.blockedTools.length ?? 0} blocked · manage in Tool access below`}
        />
      </SettingsGroup>
      <SettingsGroup
        title="Tool access"
        description={`${MOBILE_MCP_TOOL_CATALOG.length - blocked.size} of ${MOBILE_MCP_TOOL_CATALOG.length} tools available. Blocked tools are hidden from every app.`}
      >
        <View style={{ paddingHorizontal: 12, paddingTop: 8 }}>
          <TextInput
            accessibilityLabel="Search tools"
            placeholder="Search tools"
            placeholderTextColor={tokens.foregroundMuted}
            value={toolSearch}
            onChangeText={setToolSearch}
            style={{
              minHeight: 44,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              borderRadius: 12,
              paddingHorizontal: 12,
              color: tokens.foreground,
            }}
          />
        </View>
        <SettingsLink
          title="Allow all tools"
          description="Make every MCP tool available to connected apps"
          onPress={
            !live || !settings || savingSettings || blocked.size === 0
              ? undefined
              : () => void save({ blockedTools: [] })
          }
        />
        <SettingsLink
          title="Block all delete tools"
          description="Block tools that delete, remove, archive or otherwise destroy data"
          onPress={
            !live || !settings || savingSettings
              ? undefined
              : () =>
                  void save({
                    blockedTools: [...new Set([...blocked, ...MOBILE_MCP_DESTRUCTIVE_TOOL_NAMES])],
                  })
          }
        />
        <SettingsSwitch
          title="Technical details"
          description="Show raw MCP tool identifiers"
          checked={showToolDetails}
          onChange={setShowToolDetails}
        />
        {visibleTools.length === 0 ? <SettingsLink title="No tools match your search" /> : null}
        {visibleTools.map((tool) => (
          <SettingsSwitch
            key={tool.name}
            title={tool.title}
            description={
              showToolDetails
                ? `${DOMAIN_LABEL[tool.domain] ?? tool.domain} · ${tool.name}${tool.destructive ? ' · Delete' : ''}`
                : `${DOMAIN_LABEL[tool.domain] ?? tool.domain}${tool.destructive ? ' · Delete' : ''}`
            }
            checked={!blocked.has(tool.name)}
            disabled={!live || !settings || savingSettings}
            onChange={(allowed) => toggleTool(tool.name, allowed)}
          />
        ))}
      </SettingsGroup>
      {message ? (
        <Typography
          variant="small"
          accessibilityRole="alert"
          style={{ color: tokens.destructive, paddingHorizontal: 8 }}
        >
          {message}
        </Typography>
      ) : null}
      <SettingsGroup title="Connected apps">
        {grants === undefined ? (
          <SettingsLink title={live ? 'Loading…' : 'Connect to see your apps'} />
        ) : active.length ? (
          active.map((grant) => {
            const expanded = open === String(grant.id);
            return (
              <React.Fragment key={grant.id}>
                <SettingsLink
                  icon={<Unplug size={19} color={tone('info')} />}
                  tone="info"
                  title={grant.clientName}
                  description={`Since ${when(grant.createdAt)} · ${grant.scopes.map((scope) => SCOPES[scope] ?? scope).join(', ')}`}
                  value={expanded ? 'Close' : 'Manage'}
                  onPress={() => setOpen(expanded ? null : String(grant.id))}
                />
                {expanded
                  ? [
                      ...(
                        [
                          'finapp:write:finance',
                          'finapp:write:groups',
                          'finapp:write:social',
                          'finapp:write:personal',
                        ] as const
                      ).map((scope) => (
                        <SettingsSwitch
                          key={scope}
                          title={`Change ${SCOPES[scope]!.toLowerCase()}`}
                          checked={(
                            scopeUpdates.current.get(String(grant.id))?.scopes ?? grant.scopes
                          ).includes(scope)}
                          disabled={!live}
                          onChange={(next) => {
                            const grantId = String(grant.id);
                            let update = scopeUpdates.current.get(grantId);
                            if (!update) {
                              update = createScopeUpdateState(grant.scopes);
                              scopeUpdates.current.set(grantId, update);
                            }
                            void queueScopeUpdate(update, scope, next, (scopes) =>
                              updateScopes({
                                grantId: grant.id as Id<'mcpOAuthGrants'>,
                                scopes,
                              }),
                            )
                              .then(() => setMessage(''))
                              .catch(() =>
                                setMessage('Could not update app permissions. Try again.'),
                              );
                          }}
                        />
                      )),
                      <SettingsLink
                        key="disconnect"
                        danger
                        title={`Disconnect ${grant.clientName}`}
                        onPress={() =>
                          Alert.alert(
                            `Disconnect ${grant.clientName}?`,
                            'It loses access right away.',
                            [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Disconnect',
                                style: 'destructive',
                                onPress: () =>
                                  void revoke({ grantId: grant.id as Id<'mcpOAuthGrants'> }),
                              },
                            ],
                          )
                        }
                      />,
                    ]
                  : null}
              </React.Fragment>
            );
          })
        ) : (
          <SettingsLink
            title="No apps connected"
            description="Add Finapp as a connector in ChatGPT or Claude to get started."
          />
        )}
      </SettingsGroup>
      <SettingsGroup title="Set up">
        <SettingsLink
          icon={<ExternalLink size={19} color={tone('primary')} />}
          tone="primary"
          title="MCP dashboard"
          description="Server URL, tool catalogue, widgets, activity log and OAuth setup"
          onPress={() => void Linking.openURL(mcpDashboardUrl)}
        />
      </SettingsGroup>
      <SettingsGroup title="Your client credentials">
        {clients?.length ? (
          <>
            <SettingsSwitch
              title="Technical details"
              description="Show client ID prefixes and OAuth auth methods"
              checked={showCredentialDetails}
              onChange={setShowCredentialDetails}
            />
            {clients.map((client) => (
              <SettingsLink
                key={client.clientId}
                icon={<KeySquare size={19} color={tone('warning')} />}
                tone="warning"
                title={client.clientName}
                description={
                  showCredentialDetails
                    ? `${formatTokenEndpointAuthMethod(client.tokenEndpointAuthMethod)} · ${client.clientId.slice(0, 12)}… · ${client.tokenEndpointAuthMethod}`
                    : formatTokenEndpointAuthMethod(client.tokenEndpointAuthMethod)
                }
                value="Delete"
                onPress={() =>
                  Alert.alert(`Delete ${client.clientName}?`, 'Apps using it are disconnected.', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: () => void removeClient({ clientId: client.clientId }),
                    },
                  ])
                }
              />
            ))}
          </>
        ) : (
          <SettingsLink
            icon={<KeySquare size={19} color={tone()} />}
            title="Create client credentials"
            description="On the MCP dashboard, for ChatGPT’s “your own credentials”"
            onPress={() => void Linking.openURL(mcpDashboardUrl)}
          />
        )}
      </SettingsGroup>
    </SettingsScreen>
  );
}
