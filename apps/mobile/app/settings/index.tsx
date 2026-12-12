import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  Bell,
  Bot,
  CircleUserRound,
  CircleArrowUp,
  Coins,
  Eye,
  Info,
  KeyRound,
  Palette,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Trash2,
  LayoutDashboard,
  Terminal,
  SlidersHorizontal,
} from 'lucide-react-native';
import {
  SettingsChoice,
  SettingsGroup,
  SettingsLink,
  SettingsScreen,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { resolveUsageMode, type UsageMode } from '@convex/users/domain';
import { useTheme } from '@finapp/ui/native';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import type { LocalRecord } from '@/local/repository';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useAppUpdate } from '@/providers/UpdateProvider';
import { isNewerVersion, updateStatusLabel } from '@/lib/updates/model';
import { toast } from '@/lib/toast';

const back = () =>
  router.canGoBack() ? router.back() : router.navigate('/(tabs)/profile' as never);

export default function SettingsHubScreen() {
  const { userId, isConnected, syncWindow } = useLocalSync();
  const live = Boolean(userId && isConnected);
  const { data: profiles } = useLocalRecords<LocalRecord>(userId, 'profile');
  const { data: settingsRecords } = useLocalRecords<LocalRecord>(userId, 'settings');
  const profile = profiles?.[0];
  const settings = settingsRecords?.[0];
  const usageMode = resolveUsageMode(settings);
  const [savingMode, setSavingMode] = React.useState(false);

  async function changeUsageMode(next: UsageMode) {
    if (!userId || savingMode || next === usageMode) return;
    setSavingMode(true);
    try {
      const currentProfile = profile ?? { id: userId, ownerId: userId };
      const profileId = String(currentProfile.id ?? currentProfile._id ?? userId);
      const nextSettings: LocalRecord = {
        ...(settings ?? { id: `settings:${userId}`, ownerId: userId, userId }),
        usageMode: next,
      };
      await commitLocalWrite(
        userId,
        'profile',
        'user.update',
        { ...currentProfile, id: profileId },
        { usageMode: next },
        {
          recordId: profileId,
          relatedRecords: [{ entityType: 'settings', record: nextSettings }],
        },
      );
    } finally {
      setSavingMode(false);
    }
  }
  const { appearance } = useTheme();
  const tone = useSettingsToneColor();
  const finai = useQuery(api.ai.settings.get, live ? {} : 'skip');
  const grants = useQuery(api.mcpOAuth.listGrants, live ? { limit: 50 } : 'skip');
  const active = grants?.filter((grant) => grant.revokedAt === undefined).length ?? 0;
  const currency = typeof profile?.defaultCurrency === 'string' ? profile.defaultCurrency : 'INR';
  const go = (path: string) => () => router.push(path as never);
  const update = useAppUpdate();
  const [manualCheck, setManualCheck] = React.useState(false);
  const updateReady = update.status.kind === 'available' || update.status.kind === 'required';
  async function checkForUpdates() {
    if (updateReady) {
      update.requestSheet();
      return;
    }
    setManualCheck(true);
    try {
      const result = await update.check(true);
      if (result.release && isNewerVersion(result.release.version, update.currentVersion))
        update.requestSheet();
      else if (!result.ok)
        toast.info('Couldn’t check for updates', {
          description: 'Check your connection and try again.',
        });
      else toast.success('You’re on the latest version');
    } finally {
      setManualCheck(false);
    }
  }
  return (
    <SettingsScreen title="Settings" subtitle="Account, preferences, AI and privacy" onBack={back}>
      <SettingsGroup title="Account">
        <SettingsLink
          icon={<CircleUserRound size={19} color={tone('primary')} />}
          tone="primary"
          title="Edit profile"
          description="Name, username, photo and contact details"
          onPress={go('/profile/edit')}
        />
        <SettingsLink
          icon={<ShieldCheck size={19} color={tone('positive')} />}
          tone="positive"
          title="Security"
          description="Two-factor, devices, sign-in alerts and app lock"
          onPress={go('/settings/security')}
        />
      </SettingsGroup>

      <SettingsGroup title="AI">
        <SettingsLink
          icon={<Bot size={19} color={tone('violet')} />}
          tone="violet"
          title="FinAI"
          description="Tone, language, data access, actions and chat mentions"
          value={finai ? (finai.enabled ? 'On' : 'Off') : undefined}
          onPress={go('/settings/ai/finai')}
        />
        <SettingsLink
          icon={<KeyRound size={19} color={tone('warning')} />}
          tone="warning"
          title="API keys"
          description="Bring your own OpenAI, Anthropic, Gemini or OpenRouter key"
          onPress={go('/settings/ai/keys')}
        />
        <SettingsLink
          icon={<PlugZap size={19} color={tone('info')} />}
          tone="info"
          title="MCP connections"
          description="ChatGPT, Claude and other apps connected to your Finapp"
          value={grants ? `${active} active` : undefined}
          onPress={go('/settings/ai/mcp')}
        />
        <SettingsLink
          icon={<LayoutDashboard size={19} color={tone('primary')} />}
          tone="primary"
          title="MCP dashboard"
          description="Server URL, tools, widgets, activity and OAuth setup"
          onPress={() => void Linking.openURL('https://fin.neeraj.fyi/mcp/dashboard')}
        />
      </SettingsGroup>

      <SettingsGroup title="Developer">
        <SettingsLink
          icon={<Terminal size={19} color={tone('positive')} />}
          tone="positive"
          title="API & developer"
          description="Access tokens, OAuth apps, connected apps, webhooks and API activity"
          onPress={go('/settings/developer')}
        />
      </SettingsGroup>

      <SettingsGroup title="Preferences">
        <SettingsChoice
          title="Workspace focus"
          description={
            usageMode === 'shared'
              ? 'Keeps Groups and split shortcuts prominent in navigation and quick add.'
              : 'Keeps navigation focused on personal tracking. Groups stay available anytime.'
          }
          value={usageMode}
          disabled={!userId || savingMode}
          options={[
            { value: 'personal', label: 'Personal' },
            { value: 'shared', label: 'Personal + groups' },
          ]}
          onChange={(next) => void changeUsageMode(next)}
        />
        <SettingsLink
          icon={<Palette size={19} color={tone('violet')} />}
          tone="violet"
          title="Appearance"
          description="Theme and accent colour"
          value={`${appearance.charAt(0).toUpperCase()}${appearance.slice(1)}`}
          onPress={go('/settings/appearance')}
        />
        <SettingsLink
          icon={<Coins size={19} color={tone('warning')} />}
          tone="warning"
          title="Currency"
          description="Default currency for new records"
          value={currency}
          onPress={go('/settings/currency')}
        />
        <SettingsLink
          icon={<SlidersHorizontal size={19} color={tone('primary')} />}
          tone="primary"
          title="Transaction defaults"
          description="Account and categories new transactions start with"
          onPress={go('/settings/defaults')}
        />
        <SettingsLink
          icon={<Bell size={19} color={tone('info')} />}
          tone="info"
          title="Notifications"
          description="Reminders, group activity and alerts"
          onPress={go('/settings/notifications')}
        />
      </SettingsGroup>

      <SettingsGroup title="Data and privacy">
        <SettingsLink
          icon={<RefreshCw size={19} color={tone('positive')} />}
          tone="positive"
          title="Sync"
          description="How much history this device keeps offline"
          value={syncWindow === 'all' ? 'All history' : `${syncWindow} days`}
          onPress={go('/settings/sync')}
        />
        <SettingsLink
          icon={<Trash2 size={19} color={tone('danger')} />}
          tone="danger"
          title="Trash"
          description="Restore deleted items and choose when they’re cleared"
          onPress={go('/trash')}
        />
        <SettingsLink
          icon={<Eye size={19} color={tone('primary')} />}
          tone="primary"
          title="Privacy"
          description="Who can find you, activity status, export and account"
          onPress={go('/settings/privacy')}
        />
        <SettingsLink
          icon={<CircleArrowUp size={19} color={tone(updateReady ? 'primary' : 'positive')} />}
          tone={updateReady ? 'primary' : 'positive'}
          title="Check for updates"
          description={`Finapp v${update.currentVersion} · ${manualCheck ? 'Checking…' : updateStatusLabel(update.status)}`}
          onPress={manualCheck ? undefined : () => void checkForUpdates()}
        />
        <SettingsLink
          icon={<Info size={19} color={tone()} />}
          title="About"
          description="Version, updates and diagnostics"
          onPress={go('/about')}
        />
      </SettingsGroup>
    </SettingsScreen>
  );
}
