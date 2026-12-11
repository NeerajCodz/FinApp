import React, { useState } from 'react';
import { router } from 'expo-router';
import { Cloud, CloudOff, History, TriangleAlert } from 'lucide-react-native';
import { Button } from '@finapp/ui/native';
import {
  SettingsGroup,
  SettingsHero,
  SettingsItem,
  SettingsLink,
  SettingsScreen,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { toast } from '@/lib/toast';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import type { LocalSyncWindow } from '@/local/repository';

function formatConflictRecord(record: Record<string, unknown>): string {
  return (
    JSON.stringify(
      record,
      (_key, value: unknown) => (typeof value === 'bigint' ? `${value.toString()}n` : value),
      2,
    ) ?? 'null'
  );
}

const options: { value: LocalSyncWindow; label: string }[] = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 365, label: '365 days' },
  { value: 'all', label: 'Everything' },
];

export default function SyncSettingsScreen() {
  const tone = useSettingsToneColor();
  const {
    syncWindow,
    setSyncWindow,
    isConnected,
    isSyncing,
    syncError,
    failedEntries,
    conflicts,
    retryNow,
    retryEntry,
    resolveConflict,
  } = useLocalSync();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeAction, setActiveAction] = useState<string | null>(null);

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
                : 'Everything is synced'
        }
        description={
          !isConnected
            ? 'Changes save on this phone and sync when you reconnect.'
            : (readableSyncError ??
              'Finapp keeps a copy on this phone so it opens fast and works offline.')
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
          {failedEntries.map((entry) => (
            <SettingsItem
              key={entry.localId}
              title={entry.operation}
              description={
                entry.lastError
                  ? describeSyncError(entry.lastError, 'Cloud rejected this change.')
                  : 'Cloud rejected this change.'
              }
              trailing={
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!isConnected || isSyncing || activeAction !== null}
                  onPress={() =>
                    void runAction(`retry:${entry.localId}`, 'Couldn’t retry this change', () =>
                      retryEntry(entry.localId),
                    )
                  }
                >
                  Retry
                </Button>
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
      {conflicts.length > 0 ? (
        <SettingsGroup title="Conflicts">
          {conflicts.map((conflict) => {
            const localValue = formatConflictRecord(conflict.localRecord);
            const cloudValue = formatConflictRecord(conflict.cloudRecord);
            return (
              <SettingsItem
                key={conflict.id}
                title={`${conflict.entityType} · ${conflict.recordId}`}
                description={`On this device:\n${localValue}\n\nIn cloud:\n${cloudValue}`}
                trailing={
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isSyncing || activeAction !== null}
                      onPress={() =>
                        void runAction(
                          `resolve:${conflict.id}`,
                          'Couldn’t resolve this conflict',
                          () => resolveConflict(conflict.id, 'local'),
                        )
                      }
                    >
                      Keep this device
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isSyncing || activeAction !== null}
                      onPress={() =>
                        void runAction(
                          `resolve:${conflict.id}`,
                          'Couldn’t resolve this conflict',
                          () => resolveConflict(conflict.id, 'cloud'),
                        )
                      }
                    >
                      Use cloud
                    </Button>
                  </>
                }
              />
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
