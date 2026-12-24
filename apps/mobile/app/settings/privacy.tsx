import React from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  Clock3,
  Download,
  Eye,
  HardDrive,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  TriangleAlert,
} from 'lucide-react-native';
import { Button, Text, useTheme } from '@finapp/ui/native';
import {
  SettingsChoice,
  SettingsGroup,
  SettingsHero,
  SettingsItem,
  SettingsLink,
  SettingsScreen,
  SettingsSwitch,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { toast } from '@/lib/toast';
import { shareExportBundle } from '@/lib/export';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import type { LocalRecord } from '@/local/repository';

type PrivacyPatch = {
  showActive?: boolean;
  showLastSeen?: boolean;
  discoverable?: boolean;
  friendRequests?: 'everyone' | 'nobody';
};

type ExportStatus =
  { kind: 'idle' } | { kind: 'shared'; filename: string } | { kind: 'error'; message: string };

/** Who can see and reach you, what Finapp keeps on this phone, and your data. */
export default function PrivacySettingsScreen() {
  const { tokens } = useTheme();
  const tone = useSettingsToneColor();
  const { userId, isConnected } = useLocalSync();
  const stored = useQuery(api.security.privacy, isConnected ? {} : 'skip');
  const update = useMutation(api.security.updatePrivacy);
  const requestDeletion = useMutation(api.security.requestDeletion);
  const [local, setLocal] = React.useState<typeof stored>(undefined);
  const [exporting, setExporting] = React.useState(false);
  const [exportStatus, setExportStatus] = React.useState<ExportStatus>({ kind: 'idle' });
  React.useEffect(() => {
    if (stored) setLocal(stored);
  }, [stored]);
  const settings = local ?? stored;

  const accounts = useLocalRecords<LocalRecord>(userId, 'account');
  const transactions = useLocalRecords<LocalRecord>(userId, 'transaction');
  const categories = useLocalRecords<LocalRecord>(userId, 'category');
  const groups = useLocalRecords<LocalRecord>(userId, 'group');
  const settlements = useLocalRecords<LocalRecord>(userId, 'settlement');
  const budgets = useLocalRecords<LocalRecord>(userId, 'budget');
  const goals = useLocalRecords<LocalRecord>(userId, 'goal');
  const goalContributions = useLocalRecords<LocalRecord>(userId, 'goalContribution');
  const recurringRules = useLocalRecords<LocalRecord>(userId, 'recurringRule');
  const records = [
    accounts,
    transactions,
    categories,
    groups,
    settlements,
    budgets,
    goals,
    goalContributions,
    recurringRules,
  ];
  const ready =
    !!userId &&
    records.every((state) => !state.loading && !state.error && state.data !== undefined);

  const readErrors = records.some((state) => !!state.error);
  const save = async (patch: PrivacyPatch) => {
    if (!settings) return;
    const previous = settings;
    setLocal({ ...settings, ...patch });
    try {
      const next = await update(patch);
      setLocal((current) => ({ ...current, ...next }));
    } catch {
      setLocal(previous);
      toast.error('Couldn’t save that change');
    }
  };

  const exportData = async () => {
    if (exporting || !ready) return;
    setExporting(true);
    setExportStatus({ kind: 'idle' });
    try {
      const archive = await shareExportBundle({
        accounts: accounts.data!,
        transactions: transactions.data!,
        categories: categories.data!,
        groups: groups.data!,
        settlements: settlements.data!,
        budgets: budgets.data!,
        goals: goals.data!,
        goal_contributions: goalContributions.data!,
        recurring_rules: recurringRules.data!,
      });
      setExportStatus({ kind: 'shared', filename: archive.filename });
    } catch (cause) {
      const message =
        cause instanceof Error && cause.message
          ? cause.message
          : 'Couldn’t export your backup. Try again.';
      setExportStatus({ kind: 'error', message });
      toast.error(message);
    } finally {
      setExporting(false);
    }
  };

  const summaryItems = ready
    ? [
        { count: accounts.data!.length, label: 'accounts', fullWidth: false },
        { count: transactions.data!.length, label: 'transactions', fullWidth: false },
        { count: categories.data!.length, label: 'categories', fullWidth: false },
        { count: groups.data!.length, label: 'groups', fullWidth: false },
        { count: settlements.data!.length, label: 'settlements', fullWidth: false },
        { count: budgets.data!.length, label: 'budgets', fullWidth: false },
        { count: goals.data!.length, label: 'goals', fullWidth: false },
        { count: goalContributions.data!.length, label: 'contributions', fullWidth: false },
        { count: recurringRules.data!.length, label: 'recurring rules', fullWidth: true },
      ]
    : [];

  const disabled = !isConnected || !settings;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  return (
    <SettingsScreen title="Privacy" subtitle="Visibility, data and your account" onBack={back}>
      <SettingsHero
        icon={<ShieldCheck size={22} color={tone('positive')} />}
        title="Your amounts stay private"
        description="Balances, amounts, account names and notes are never in telemetry, and only people you split with see shared expenses."
      />

      <SettingsGroup title="Who can find you" description="People search and friend requests">
        <SettingsSwitch
          icon={<Search size={19} color={tone('info')} />}
          tone="info"
          title="Show me in search"
          description="Off: people need your exact username to find you"
          checked={settings?.discoverable ?? true}
          disabled={disabled}
          onChange={(discoverable) => void save({ discoverable })}
        />
        <SettingsChoice
          title="Friend requests from"
          value={settings?.friendRequests ?? 'everyone'}
          disabled={disabled}
          options={[
            { value: 'everyone', label: 'Everyone' },
            { value: 'nobody', label: 'Nobody' },
          ]}
          onChange={(friendRequests) => void save({ friendRequests })}
        />
        <SettingsItem
          icon={<UserPlus size={19} color={tone()} />}
          title="Groups and splits"
          description="People can still add you to a group or split once you share an invite link with them."
        />
      </SettingsGroup>

      <SettingsGroup title="Activity status" description="What people in your chats see">
        <SettingsSwitch
          icon={<Eye size={19} color={tone('positive')} />}
          tone="positive"
          title="Show when I’m active"
          description="Also shows when you’re typing"
          checked={settings?.showActive ?? true}
          disabled={disabled}
          onChange={(showActive) => void save({ showActive })}
        />
        <SettingsSwitch
          icon={<Clock3 size={19} color={tone('violet')} />}
          tone="violet"
          title="Show my last seen"
          checked={settings?.showLastSeen ?? true}
          disabled={disabled}
          onChange={(showLastSeen) => void save({ showLastSeen })}
        />
      </SettingsGroup>

      <SettingsGroup title="Your data">
        <View style={{ paddingHorizontal: 12, paddingVertical: 14, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: readErrors ? `${tone('warning')}26` : `${tone('primary')}26`,
              }}
            >
              {readErrors ? (
                <TriangleAlert size={19} color={tone('warning')} />
              ) : (
                <Download size={19} color={tone('primary')} />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ color: tokens.foreground, fontSize: 15, fontWeight: '600' }}>
                Export your data
              </Text>
              <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
                ZIP archive · 9 CSV files · Opens share sheet
              </Text>
            </View>
          </View>

          <View
            style={{
              borderRadius: 12,
              backgroundColor: tokens.surfaceSubtle,
              paddingHorizontal: 14,
              paddingVertical: 12,
            }}
          >
            {ready ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 }}>
                {summaryItems.map((item) => (
                  <View
                    key={item.label}
                    style={{
                      width: item.fullWidth ? '100%' : '50%',
                      paddingRight: item.fullWidth ? 0 : 8,
                    }}
                  >
                    <Text
                      style={{
                        color: tokens.foregroundMuted,
                        fontSize: 13,
                        lineHeight: 18,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      <Text style={{ color: tokens.foreground, fontWeight: '600' }}>
                        {item.count}
                      </Text>{' '}
                      {item.label}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={{ color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
                {readErrors
                  ? 'Your saved data couldn’t be read. Try again.'
                  : userId
                    ? 'Counting your records…'
                    : 'Sign in to count your records.'}
              </Text>
            )}
          </View>

          {readErrors ? (
            <Button
              variant="outline"
              style={{ width: '100%' }}
              onPress={() => records.forEach((state) => state.error && state.retry())}
            >
              Retry
            </Button>
          ) : (
            <View style={{ gap: 8 }}>
              <Button
                variant="primary"
                style={{ width: '100%' }}
                disabled={!ready || exporting}
                onPress={() => void exportData()}
              >
                {exporting ? 'Preparing archive…' : 'Export backup'}
              </Button>
              {exportStatus.kind === 'error' ? (
                <View style={{ gap: 8, alignItems: 'center' }}>
                  <Text
                    style={{
                      color: tokens.expense,
                      fontSize: 12,
                      lineHeight: 17,
                      textAlign: 'center',
                    }}
                  >
                    {exportStatus.message}
                  </Text>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!ready || exporting}
                    onPress={() => void exportData()}
                  >
                    Retry
                  </Button>
                </View>
              ) : (
                <Text
                  style={{
                    color: tokens.foregroundMuted,
                    fontSize: 12,
                    lineHeight: 17,
                    textAlign: 'center',
                  }}
                >
                  {exportStatus.kind === 'shared'
                    ? `Opened share sheet for ${exportStatus.filename}.`
                    : 'Saves locally first, then opens your system share sheet.'}
                </Text>
              )}
            </View>
          )}
        </View>
        <SettingsItem
          icon={<HardDrive size={19} color={tone()} />}
          title="Copy on this phone"
          description="Finapp keeps an encrypted copy on this phone so it works offline. Signing out removes it."
        />
        <SettingsLink
          icon={<Trash2 size={19} color={tone('warning')} />}
          tone="warning"
          title="Trash"
          description="Deleted items and when they’re removed for good"
          onPress={() => router.push('/settings/trash' as never)}
        />
      </SettingsGroup>

      <SettingsGroup title="Account">
        {settings?.deletionRequestedAt ? (
          <SettingsItem
            icon={<Trash2 size={19} color={tone('danger')} />}
            tone="danger"
            title="Deletion requested"
            description={`Requested on ${new Date(settings.deletionRequestedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Your account and data will be permanently deleted.`}
            trailing={
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                onPress={() =>
                  void requestDeletion({ cancel: true })
                    .then(() => toast.success('Deletion cancelled'))
                    .catch(() => toast.error('Couldn’t cancel'))
                }
              >
                Cancel request
              </Button>
            }
          />
        ) : (
          <SettingsLink
            icon={<Trash2 size={19} color={tone('danger')} />}
            danger
            title="Delete my account"
            description="Permanently delete your account and data. You can cancel until it’s processed."
            onPress={
              disabled
                ? undefined
                : () =>
                    Alert.alert(
                      'Delete your account?',
                      'Your account and all its data will be permanently deleted. Export anything you want to keep first. You can cancel until it’s processed.',
                      [
                        { text: 'Keep account', style: 'cancel' },
                        {
                          text: 'Request deletion',
                          style: 'destructive',
                          onPress: () =>
                            void requestDeletion({})
                              .then(() => toast.success('Deletion requested'))
                              .catch(() => toast.error('Couldn’t send the request')),
                        },
                      ],
                    )
            }
          />
        )}
      </SettingsGroup>

      {!isConnected ? (
        <SettingsGroup>
          <SettingsItem
            title="Offline"
            description="You’re offline. Reconnect to change privacy settings."
          />
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}
