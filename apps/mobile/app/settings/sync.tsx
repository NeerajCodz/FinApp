import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Cloud, CloudOff, History, TriangleAlert } from 'lucide-react-native';
import { Button, Text, useTheme } from '@finapp/ui/native';
import {
  SettingsGroup,
  SettingsHero,
  SettingsItem,
  SettingsLink,
  SettingsScreen,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import {
  formatConflictSummary,
  formatFailedChange,
  type SyncDisplayLookup,
} from '@finapp/ui/finance/sync-display';
import { toast } from '@/lib/toast';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { readLocal, type LocalSyncWindow } from '@/local/repository';
import { deserializeLocalValue } from '@/local/serialization';

const options: { value: LocalSyncWindow; label: string }[] = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 365, label: '365 days' },
  { value: 'all', label: 'Everything' },
];

function decodeOutboxPayload(payload: string): Record<string, unknown> | undefined {
  try {
    const parsed = deserializeLocalValue<unknown>(payload);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export default function SyncSettingsScreen() {
  const { tokens } = useTheme();
  const tone = useSettingsToneColor();
  const {
    userId,
    syncWindow,
    setSyncWindow,
    isConnected,
    isSyncing,
    status,
    syncError,
    failedEntries,
    conflicts,
    retryNow,
    retryEntry,
    discardEntry,
    resolveConflict,
  } = useLocalSync();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeAction, setActiveAction] = useState<string | null>(null);
  const [confirmingDiscardId, setConfirmingDiscardId] = useState<string | null>(null);
  const [lookup, setLookup] = useState<SyncDisplayLookup>({});

  useEffect(() => {
    if (!userId || (failedEntries.length === 0 && conflicts.length === 0)) return;
    let active = true;
    void Promise.all([
      readLocal(userId, 'account'),
      readLocal(userId, 'category'),
      readLocal(userId, 'group'),
    ])
      .then(([accounts, categories, groups]) => {
        if (!active) return;
        const mapNames = (rows: readonly Record<string, unknown>[]) => {
          const result: Record<string, string> = {};
          for (const row of rows) {
            const name = typeof row.name === 'string' ? row.name : undefined;
            if (!name) continue;
            for (const key of [row.id, row._id, row.cloudId]) {
              if (typeof key === 'string' && key) result[key] = name;
            }
          }
          return result;
        };
        setLookup({
          accounts: mapNames(accounts),
          categories: mapNames(categories),
          groups: mapNames(groups),
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [conflicts.length, failedEntries.length, userId]);

  async function runAction(key: string, failureTitle: string, action: () => Promise<void>) {
    if (activeAction) return;
    setActiveAction(key);
    try {
      await action();
    } catch (cause) {
      toast.error(failureTitle, {
        description: describeSyncError(cause, 'Please try again.'),
      });
    } finally {
      setActiveAction(null);
    }
  }

  async function selectWindow(value: LocalSyncWindow) {
    if (saving || value === syncWindow) return;
    setSaving(true);
    setError('');
    try {
      await setSyncWindow(value);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update the sync window.'));
    } finally {
      setSaving(false);
    }
  }

  const problems = failedEntries.length + conflicts.length;
  const readableSyncError = syncError
    ? describeSyncError(syncError, describeSyncError('SYNC_FAILED'))
    : null;
  const needsAttention = problems > 0 || Boolean(readableSyncError);
  const balancesPending = status?.accountBalancesPending;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  return (
    <SettingsScreen title="Sync" subtitle="Offline copy and syncing" onBack={back}>
      <SettingsHero
        icon={
          !isConnected ? (
            <CloudOff size={22} color={tone()} />
          ) : needsAttention ? (
            <TriangleAlert size={22} color={tone('warning')} />
          ) : (
            <Cloud size={22} color={tone('positive')} />
          )
        }
        title={
          !isConnected
            ? 'Offline'
            : needsAttention
              ? readableSyncError && problems === 0
                ? 'Sync error'
                : `${problems} change${problems === 1 ? '' : 's'} need attention`
              : isSyncing
                ? 'Syncing…'
                : balancesPending
                  ? 'Account balances are updating'
                  : 'Everything is synced'
        }
        description={
          !isConnected
            ? 'Changes save on this phone and sync when you reconnect.'
            : (readableSyncError ??
              (balancesPending
                ? 'Run Sync now to retry refreshing account balances.'
                : 'Finapp keeps a copy on this phone so it opens fast and works offline.'))
        }
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={!isConnected || isSyncing || activeAction !== null}
            onPress={() => void runAction('sync-now', 'Couldn’t sync changes', retryNow)}
          >
            {isSyncing ? 'Syncing…' : 'Sync now'}
          </Button>
        }
      />
      {readableSyncError ? (
        <SettingsGroup title="Sync error">
          <SettingsItem title="Couldn’t sync changes" description={readableSyncError} />
        </SettingsGroup>
      ) : null}
      {failedEntries.length > 0 ? (
        <SettingsGroup title="Failed changes">
          {failedEntries.map((entry) => {
            const formatted = formatFailedChange(
              {
                operation: entry.operation,
                entityType: entry.entityType,
                payload: decodeOutboxPayload(entry.payload),
                retryCount: entry.retryCount,
                lastError: entry.lastError,
                createdAt: entry.createdAt,
                clientUpdatedAt: entry.clientUpdatedAt,
              },
              lookup,
            );
            const confirming = confirmingDiscardId === entry.localId;
            const busy = isSyncing || activeAction !== null;
            return (
              <View
                key={entry.localId}
                style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}
              >
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: tokens.foreground }]}>
                    {formatted.title}
                  </Text>
                  <Text style={[styles.cardCopy, { color: tokens.mutedForeground }]}>
                    {formatted.error}
                  </Text>
                  <Text style={[styles.cardMeta, { color: tokens.mutedForeground }]}>
                    {formatted.meta}
                  </Text>
                </View>
                {confirming ? (
                  <View style={[styles.confirmBox, { borderColor: tokens.destructive }]}>
                    <Text style={[styles.confirmCopy, { color: tokens.foreground }]}>
                      Discard this change and restore the last synced version?
                    </Text>
                    <View style={styles.actionRow}>
                      <View style={styles.actionItem}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onPress={() => setConfirmingDiscardId(null)}
                        >
                          Cancel
                        </Button>
                      </View>
                      <View style={styles.actionItem}>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onPress={() => {
                            setConfirmingDiscardId(null);
                            void runAction(
                              `discard:${entry.localId}`,
                              'Couldn’t discard this change',
                              () => discardEntry(entry.localId),
                            );
                          }}
                        >
                          Confirm discard
                        </Button>
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={styles.actionRow}>
                    <View style={styles.actionItem}>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!isConnected || busy}
                        onPress={() =>
                          void runAction(
                            `retry:${entry.localId}`,
                            'Couldn’t retry this change',
                            () => retryEntry(entry.localId),
                          )
                        }
                      >
                        Retry
                      </Button>
                    </View>
                    <View style={styles.actionItem}>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onPress={() => setConfirmingDiscardId(entry.localId)}
                      >
                        Discard change
                      </Button>
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </SettingsGroup>
      ) : null}
      {conflicts.length > 0 ? (
        <SettingsGroup title="Conflicts">
          {conflicts.map((conflict) => {
            const summary = formatConflictSummary(conflict, lookup);
            const busy = isSyncing || activeAction !== null;
            return (
              <View
                key={conflict.id}
                style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}
              >
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: tokens.foreground }]}>
                    {summary.title}
                  </Text>
                  <Text style={[styles.cardCopy, { color: tokens.mutedForeground }]}>
                    {summary.subtitle}
                  </Text>
                </View>
                <View style={styles.diffGrid}>
                  <View
                    style={[
                      styles.diffCol,
                      { backgroundColor: tokens.background, borderColor: tokens.border },
                    ]}
                  >
                    <View style={[styles.diffColHead, { borderBottomColor: tokens.border }]}>
                      <Text style={[styles.diffColTitle, { color: tokens.foreground }]}>
                        On this device
                      </Text>
                      <Text style={[styles.diffColTime, { color: tokens.mutedForeground }]}>
                        {summary.localUpdatedLabel}
                      </Text>
                    </View>
                    {summary.diffs.map((diff) => (
                      <View key={`local-${diff.field}`} style={styles.diffRow}>
                        <Text style={[styles.diffLabel, { color: tokens.mutedForeground }]}>
                          {diff.label}
                        </Text>
                        <Text style={[styles.diffValue, { color: tokens.foreground }]}>
                          {diff.localValue}
                        </Text>
                      </View>
                    ))}
                  </View>
                  <View
                    style={[
                      styles.diffCol,
                      { backgroundColor: tokens.background, borderColor: tokens.border },
                    ]}
                  >
                    <View style={[styles.diffColHead, { borderBottomColor: tokens.border }]}>
                      <Text style={[styles.diffColTitle, { color: tokens.foreground }]}>
                        In cloud
                      </Text>
                      <Text style={[styles.diffColTime, { color: tokens.mutedForeground }]}>
                        {summary.cloudUpdatedLabel}
                      </Text>
                    </View>
                    {summary.diffs.map((diff) => (
                      <View key={`cloud-${diff.field}`} style={styles.diffRow}>
                        <Text style={[styles.diffLabel, { color: tokens.mutedForeground }]}>
                          {diff.label}
                        </Text>
                        <Text style={[styles.diffValue, { color: tokens.foreground }]}>
                          {diff.cloudValue}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
                <View style={styles.actionRow}>
                  <View style={styles.actionItem}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onPress={() =>
                        void runAction(
                          `resolve:${conflict.id}:local`,
                          'Couldn’t resolve this conflict',
                          () => resolveConflict(conflict.id, 'local'),
                        )
                      }
                    >
                      Keep this device
                    </Button>
                  </View>
                  <View style={styles.actionItem}>
                    <Button
                      size="sm"
                      disabled={busy}
                      onPress={() =>
                        void runAction(
                          `resolve:${conflict.id}:cloud`,
                          'Couldn’t resolve this conflict',
                          () => resolveConflict(conflict.id, 'cloud'),
                        )
                      }
                    >
                      Use cloud
                    </Button>
                  </View>
                </View>
              </View>
            );
          })}
        </SettingsGroup>
      ) : null}
      <SettingsGroup
        title="History on this phone"
        description="How far back to download automatically. Older items load when you open them; nothing already here is removed."
      >
        {options.map((option) => (
          <SettingsLink
            key={String(option.value)}
            icon={
              <History
                size={19}
                color={tone(syncWindow === option.value ? 'primary' : undefined)}
              />
            }
            tone={syncWindow === option.value ? 'primary' : undefined}
            title={option.label}
            badge={syncWindow === option.value ? 'Selected' : undefined}
            onPress={
              saving || syncWindow === option.value
                ? undefined
                : () => void selectWindow(option.value)
            }
          />
        ))}
      </SettingsGroup>
      {error ? (
        <SettingsGroup>
          <SettingsItem title="Couldn’t change it" description={error} />
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 12,
    marginBottom: 10,
  },
  cardHeader: {
    gap: 4,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  cardCopy: {
    fontSize: 13,
    lineHeight: 18,
  },
  cardMeta: {
    fontSize: 12,
    lineHeight: 16,
  },
  confirmBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  confirmCopy: {
    fontSize: 13,
    lineHeight: 18,
  },
  diffGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  diffCol: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  diffColHead: {
    borderBottomWidth: 1,
    paddingBottom: 6,
    gap: 2,
  },
  diffColTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  diffColTime: {
    fontSize: 11,
  },
  diffRow: {
    gap: 2,
  },
  diffLabel: {
    fontSize: 11,
  },
  diffValue: {
    fontSize: 13,
    fontWeight: '500',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionItem: {
    flex: 1,
  },
});
