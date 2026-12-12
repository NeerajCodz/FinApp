'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  Bell,
  Bot,
  CircleUserRound,
  Coins,
  Eye,
  Info,
  KeyRound,
  LayoutDashboard,
  Palette,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useTheme } from '@finapp/ui/web';
import {
  SettingsChoice,
  SettingsGroup,
  SettingsLink,
  SettingsSelect,
  SettingsShell,
} from '@finapp/ui/finance';
import { resolveUsageMode, type UsageMode } from '@convex/users/domain';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { belongsToUser, idOf, localDependency, matchesId } from '../_personal';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Profile = LocalRecord & {
  defaultCurrency?: string;
  displayName?: string;
  defaultAccountId?: string | null;
  defaultExpenseCategoryId?: string | null;
  defaultIncomeCategoryId?: string | null;
  updatedAt?: number;
};
type Account = LocalRecord & { name?: string; currency?: string; archivedAt?: number };
type Category = LocalRecord & { name?: string; kind?: string; archivedAt?: number };
type DefaultSlot = 'account' | 'expense' | 'income';
const NONE = '';

export default function SettingsPage() {
  const router = useRouter();
  const { userId, isConnected, syncWindow } = useBrowserSync();
  const { appearance } = useTheme();
  const { records: profiles } = useLocalRecords<Profile>('profile');
  const { records: settingsRecords } = useLocalRecords<LocalRecord>('settings');
  const finai = useQuery(api.ai.settings.get, userId && isConnected ? {} : 'skip');
  const grants = useQuery(api.mcpOAuth.listGrants, userId && isConnected ? { limit: 50 } : 'skip');
  const profile = profiles.find((item) => userId && belongsToUser(item, userId)) ?? profiles[0];
  const settings = settingsRecords[0];
  const usageMode = resolveUsageMode(settings);
  const [savingMode, setSavingMode] = React.useState(false);
  if (!userId)
    return (
      <FinanceSignedOut
        section="YOUR ACCOUNT"
        title="Settings are ready when you are."
        description="Sign in to choose how Finapp looks, stores money, and protects your data."
      />
    );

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

  const activeConnections = grants?.filter((grant) => grant.revokedAt === undefined).length ?? 0;
  const capital = (value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
  return (
    <SettingsShell
      title="Settings"
      subtitle="Account, preferences, AI and privacy"
      onBack={() => router.push('/profile')}
      wide
    >
      <SettingsGroup title="Account">
        <SettingsLink
          icon={<CircleUserRound size={19} />}
          tone="primary"
          title="Edit profile"
          description="Name, username, photo and contact details"
          onPress={() => router.push('/profile/edit')}
        />
        <SettingsLink
          icon={<ShieldCheck size={19} />}
          tone="positive"
          title="Security"
          description="Two-factor, devices, sign-in alerts and app lock"
          onPress={() => router.push('/settings/security')}
        />
      </SettingsGroup>

      <SettingsGroup title="AI">
        <SettingsLink
          icon={<Bot size={19} />}
          tone="violet"
          title="FinAI"
          description="Tone, language, data access, actions and chat mentions"
          value={finai ? (finai.enabled ? 'On' : 'Off') : undefined}
          onPress={() => router.push('/settings/ai/finai')}
        />
        <SettingsLink
          icon={<KeyRound size={19} />}
          tone="warning"
          title="API keys"
          description="Bring your own OpenAI, Anthropic, Gemini or OpenRouter key"
          onPress={() => router.push('/settings/ai/keys')}
        />
        <SettingsLink
          icon={<PlugZap size={19} />}
          tone="info"
          title="MCP connections"
          description="ChatGPT, Claude and other apps connected to your Finapp"
          value={grants ? `${activeConnections} active` : undefined}
          onPress={() => router.push('/settings/ai/mcp')}
        />
        <SettingsLink
          icon={<LayoutDashboard size={19} />}
          tone="primary"
          title="MCP dashboard"
          description="Server URL, tools, widgets, activity and OAuth setup"
          onPress={() => router.push('/mcp/dashboard')}
        />
      </SettingsGroup>

      <SettingsGroup title="Developer">
        <SettingsLink
          icon={<Terminal size={19} />}
          tone="positive"
          title="API & developer"
          description="Access tokens, OAuth apps, connected apps, webhooks and API activity"
          onPress={() => router.push('/settings/developer')}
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
          disabled={savingMode}
          options={[
            { value: 'personal', label: 'Personal' },
            { value: 'shared', label: 'Personal + groups' },
          ]}
          onChange={(next) => void changeUsageMode(next)}
        />
        <SettingsLink
          icon={<Palette size={19} />}
          tone="violet"
          title="Appearance"
          description="Theme and accent colour"
          value={capital(appearance)}
          onPress={() => router.push('/settings/appearance')}
        />
        <SettingsLink
          icon={<Coins size={19} />}
          tone="warning"
          title="Currency"
          description="Default currency for new records"
          value={profile?.defaultCurrency ?? 'INR'}
          onPress={() => router.push('/settings/currency')}
        />
        <SettingsLink
          icon={<Bell size={19} />}
          tone="info"
          title="Notifications"
          description="Reminders, group activity and alerts"
          onPress={() => router.push('/settings/notifications')}
        />
      </SettingsGroup>

      <DefaultsSettings userId={userId} profile={profile} />

      <SettingsGroup title="Data and privacy">
        <SettingsLink
          icon={<RefreshCw size={19} />}
          tone="positive"
          title="Sync"
          description="How much history this browser keeps offline"
          value={syncWindow === 'all' ? 'All history' : `${syncWindow} days`}
          onPress={() => router.push('/settings/sync')}
        />
        <SettingsLink
          icon={<Trash2 size={19} />}
          tone="danger"
          title="Trash"
          description="Restore deleted items and choose when they’re cleared"
          onPress={() => router.push('/trash')}
        />
        <SettingsLink
          icon={<Eye size={19} />}
          tone="primary"
          title="Privacy"
          description="Who can find you, activity status, export and account"
          onPress={() => router.push('/settings/privacy')}
        />
        <SettingsLink
          icon={<Info size={19} />}
          title="About"
          description="Version, updates and diagnostics"
          onPress={() => router.push('/about')}
        />
      </SettingsGroup>
    </SettingsShell>
  );
}

/**
 * Default account and categories, pre-selected on new transactions. Writes go through the same
 * local operations the account / category screens use, so they sync like any other change.
 */
function DefaultsSettings({ userId, profile }: { userId: string; profile?: Profile }) {
  const accountState = useLocalRecords<Account>('account');
  const categoryState = useLocalRecords<Category>('category');
  const [saving, setSaving] = React.useState<DefaultSlot | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const accounts = accountState.records.filter(
    (item) => belongsToUser(item, userId) && item.archivedAt === undefined,
  );
  const categories = categoryState.records.filter(
    (item) => belongsToUser(item, userId) && item.archivedAt === undefined,
  );
  const current = (records: readonly LocalRecord[], id?: string | null) => {
    const match = id ? records.find((item) => matchesId(item, id)) : undefined;
    return match ? idOf(match) : NONE;
  };
  const values: Record<DefaultSlot, string> = {
    account: current(accounts, profile?.defaultAccountId),
    expense: current(categories, profile?.defaultExpenseCategoryId),
    income: current(categories, profile?.defaultIncomeCategoryId),
  };
  // Hide categories explicitly kept for the other type, but never the current choice.
  const categoryOptions = (slot: 'expense' | 'income') => [
    { value: NONE, label: 'None' },
    ...categories
      .filter(
        (item) =>
          item.kind !== (slot === 'expense' ? 'income' : 'expense') || idOf(item) === values[slot],
      )
      .map((item) => ({ value: idOf(item), label: item.name ?? 'Category' })),
  ];
  const disabled = !profile || saving !== null || accountState.loading || categoryState.loading;

  async function change(slot: DefaultSlot, value: string) {
    if (!profile || saving || value === values[slot]) return;
    const record =
      value === NONE
        ? undefined
        : (slot === 'account' ? accounts : categories).find((item) => idOf(item) === value);
    if (value !== NONE && !record) return;
    const id = record ? idOf(record) : null;
    const dependency = record
      ? localDependency(slot === 'account' ? 'account' : 'category', record)
      : null;
    const options = {
      recordId: idOf(profile),
      dependencies: dependency ? [dependency] : [],
      baseUpdatedAt: typeof profile.updatedAt === 'number' ? profile.updatedAt : undefined,
    };
    setSaving(slot);
    setError(null);
    try {
      if (slot === 'account')
        await commitLocalWrite(
          userId,
          'profile',
          'user.defaultAccount',
          { ...profile, defaultAccountId: id ?? undefined },
          { accountId: id },
          options,
        );
      else
        await commitLocalWrite(
          userId,
          'profile',
          'user.defaultCategory',
          {
            ...profile,
            [slot === 'expense' ? 'defaultExpenseCategoryId' : 'defaultIncomeCategoryId']:
              id ?? undefined,
          },
          { transactionType: slot, categoryId: id },
          options,
        );
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update this default.'));
    } finally {
      setSaving(null);
    }
  }

  return (
    <SettingsGroup title="Defaults" description="Pre-selected on new transactions">
      <SettingsSelect
        icon={<Wallet size={19} />}
        tone="primary"
        title="Default account"
        value={values.account}
        disabled={disabled}
        options={[
          { value: NONE, label: 'None' },
          ...accounts.map((item) => ({
            value: idOf(item),
            label: item.currency
              ? `${item.name ?? 'Account'} · ${item.currency}`
              : (item.name ?? 'Account'),
          })),
        ]}
        onChange={(value) => void change('account', value)}
      />
      <SettingsSelect
        icon={<TrendingDown size={19} />}
        tone="danger"
        title="Default expense category"
        value={values.expense}
        disabled={disabled}
        options={categoryOptions('expense')}
        onChange={(value) => void change('expense', value)}
      />
      <SettingsSelect
        icon={<TrendingUp size={19} />}
        tone="positive"
        title="Default income category"
        value={values.income}
        disabled={disabled}
        options={categoryOptions('income')}
        onChange={(value) => void change('income', value)}
      />
      {error ? (
        <p role="alert" style={{ margin: 0, color: 'var(--finapp-destructive)' }}>
          {error}
        </p>
      ) : null}
    </SettingsGroup>
  );
}
