'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Cloud, CloudOff, History, TriangleAlert } from 'lucide-react';
import { Button, Text, Typography } from '@finapp/ui/web';
import { SettingsGroup, SettingsHero, SettingsLink, SettingsShell } from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import {
  formatConflictSummary,
  formatFailedChange,
  type SyncDisplayLookup,
} from '@finapp/ui/finance/sync-display';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import type { LocalSyncWindow } from '@/lib/offline/repository';

const syncWindowOptions: { value: LocalSyncWindow; label: string }[] = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 180, label: '180 days' },
  { value: 365, label: '365 days' },
  { value: 'all', label: 'Everything' },
];

export default function SyncSettingsPage() {
  const router = useRouter();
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
    read,
  } = useBrowserSync();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const [resolvingConflict, setResolvingConflict] = React.useState<string | null>(null);
  const [discardingEntry, setDiscardingEntry] = React.useState<string | null>(null);
  const [confirmingDiscardId, setConfirmingDiscardId] = React.useState<string | null>(null);
  const [lookup, setLookup] = React.useState<SyncDisplayLookup>({});

  React.useEffect(() => {
    if (!userId || !read || (failedEntries.length === 0 && conflicts.length === 0)) return;
    let active = true;
    void Promise.all([read('account'), read('category'), read('group')])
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
  }, [conflicts.length, failedEntries.length, read, userId]);

  async function chooseConflict(conflictId: string, winner: 'local' | 'cloud') {
    if (isSyncing) return;
    setResolvingConflict(conflictId);
    setError('');
    try {
      await resolveConflict(conflictId, winner);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not resolve this conflict.'));
    } finally {
      setResolvingConflict(null);
    }
  }

  async function confirmDiscard(localId: string) {
    if (isSyncing || discardingEntry !== null) return;
    setDiscardingEntry(localId);
    setConfirmingDiscardId(null);
    setError('');
    try {
      await discardEntry(localId);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not discard this change.'));
    } finally {
      setDiscardingEntry(null);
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

  if (!userId)
    return (
      <FinanceSignedOut
        section="LOCAL SYNC"
        title="Choose your download window."
        description="Sign in to configure how much recent history is downloaded to this browser."
      />
    );

  const problems = failedEntries.length + conflicts.length;
  const readableSyncError = syncError
    ? describeSyncError(syncError, describeSyncError('SYNC_FAILED'))
    : null;
  const needsAttention = problems > 0 || Boolean(readableSyncError);
  const balancesPending = status?.accountBalancesPending;
  return (
    <SettingsShell
      title="Sync"
      subtitle="Offline copy and syncing"
      onBack={() => router.push('/settings')}
    >
      <SettingsHero
        icon={
          !isConnected ? (
            <CloudOff size={22} />
          ) : needsAttention ? (
            <TriangleAlert size={22} />
          ) : (
            <Cloud size={22} />
          )
        }
        title={
          !isConnected
            ? 'Offline'
            : isSyncing
              ? 'Syncing…'
              : needsAttention
                ? problems
                  ? `${problems} change${problems === 1 ? '' : 's'} need attention`
                  : 'Sync needs attention'
                : balancesPending
                  ? 'Account balances are updating'
                  : 'Everything is synced'
        }
        description={
          readableSyncError ??
          (!isConnected
            ? 'Changes save in this browser and sync when you reconnect.'
            : balancesPending
              ? 'Run Sync now to retry refreshing account balances.'
              : 'Finapp keeps a copy in this browser so it opens fast and works offline.')
        }
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={!isConnected || isSyncing}
            onPress={() => void retryNow()}
          >
            {isSyncing ? 'Syncing…' : 'Sync now'}
          </Button>
        }
      />
      {needsAttention ? (
        <SettingsGroup title="Needs attention">
          {readableSyncError ? (
            <p role="alert" style={{ margin: 0, color: 'var(--finapp-destructive)' }}>
              {readableSyncError}
            </p>
          ) : null}
          {failedEntries.length > 0 ? (
            <div className="finance-sync-issues" role="region" aria-label="Failed changes">
              <Typography as="h4" variant="small" className="finance-sync-section-title">
                Failed changes
              </Typography>
              {failedEntries.map((entry) => {
                const formatted = formatFailedChange(entry, lookup);
                const confirming = confirmingDiscardId === entry.localId;
                const busy = isSyncing || discardingEntry !== null;
                return (
                  <div className="finance-sync-issue" key={entry.localId}>
                    <div className="finance-sync-issue-header">
                      <Typography as="h5" variant="small" className="finance-sync-issue-title">
                        {formatted.title}
                      </Typography>
                      <Text className="finance-sync-issue-copy">{formatted.error}</Text>
                      <span className="finance-sync-issue-meta">{formatted.meta}</span>
                    </div>
                    {confirming ? (
                      <div
                        className="finance-sync-confirm"
                        role="group"
                        aria-label="Confirm discard"
                      >
                        <Text className="finance-sync-confirm-copy">
                          Discard this change and restore the last synced version?
                        </Text>
                        <div className="finance-sync-issue-actions">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onPress={() => setConfirmingDiscardId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onPress={() => void confirmDiscard(entry.localId)}
                          >
                            Confirm discard
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="finance-sync-issue-actions">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!isConnected || busy}
                          onPress={() =>
                            void retryEntry(entry.localId).catch((cause: unknown) =>
                              setError(describeSyncError(cause, 'Could not retry this change.')),
                            )
                          }
                        >
                          Retry
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="finance-sync-discard-button"
                          disabled={busy}
                          onPress={() => setConfirmingDiscardId(entry.localId)}
                        >
                          Discard change
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}
          {conflicts.length > 0 ? (
            <div className="finance-sync-issues" role="region" aria-label="Sync conflicts">
              <Typography as="h4" variant="small" className="finance-sync-section-title">
                Conflicts
              </Typography>
              {conflicts.map((conflict) => {
                const summary = formatConflictSummary(conflict, lookup);
                return (
                  <div className="finance-sync-issue" key={conflict.id}>
                    <div className="finance-sync-issue-header">
                      <Typography as="h5" variant="small" className="finance-sync-issue-title">
                        {summary.title}
                      </Typography>
                      <Text className="finance-sync-issue-copy">{summary.subtitle}</Text>
                    </div>
                    <div className="finance-sync-diff-grid">
                      <div className="finance-sync-diff-col">
                        <div className="finance-sync-diff-col-head">
                          <strong>On this device</strong>
                          <span>{summary.localUpdatedLabel}</span>
                        </div>
                        <dl className="finance-sync-diff-list">
                          {summary.diffs.map((diff) => (
                            <div className="finance-sync-diff-row" key={`local-${diff.field}`}>
                              <dt>{diff.label}</dt>
                              <dd data-numeric={diff.field.endsWith('Minor') ? 'true' : undefined}>
                                {diff.localValue}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                      <div className="finance-sync-diff-col">
                        <div className="finance-sync-diff-col-head">
                          <strong>In cloud</strong>
                          <span>{summary.cloudUpdatedLabel}</span>
                        </div>
                        <dl className="finance-sync-diff-list">
                          {summary.diffs.map((diff) => (
                            <div className="finance-sync-diff-row" key={`cloud-${diff.field}`}>
                              <dt>{diff.label}</dt>
                              <dd data-numeric={diff.field.endsWith('Minor') ? 'true' : undefined}>
                                {diff.cloudValue}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    </div>
                    <div className="finance-sync-issue-actions">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSyncing || resolvingConflict !== null}
                        onPress={() => void chooseConflict(conflict.id, 'local')}
                      >
                        Keep this device
                      </Button>
                      <Button
                        size="sm"
                        disabled={isSyncing || resolvingConflict !== null}
                        onPress={() => void chooseConflict(conflict.id, 'cloud')}
                      >
                        Use cloud
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
        </SettingsGroup>
      ) : null}
      <SettingsGroup
        title="History in this browser"
        description="How far back to download automatically. Older items load when you open them; nothing already here is removed."
      >
        <div role="radiogroup" aria-label="History in this browser" style={{ display: 'grid' }}>
          {syncWindowOptions.map((option) => (
            <SettingsLink
              key={String(option.value)}
              icon={<History size={19} />}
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
        </div>
      </SettingsGroup>
      {error ? (
        <p
          role="alert"
          style={{ margin: 0, gridColumn: '1 / -1', color: 'var(--finapp-destructive)' }}
        >
          {error}
        </p>
      ) : null}
    </SettingsShell>
  );
}
