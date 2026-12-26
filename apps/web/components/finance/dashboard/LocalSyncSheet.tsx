import React from 'react';
import { Check, History, TriangleAlert } from 'lucide-react';
import { Button, Sheet, Text, Typography } from '@finapp/ui/web';
import {
  formatConflictSummary,
  formatFailedChange,
  type SyncDisplayLookup,
} from '@finapp/ui/finance/sync-display';
import type { LocalConflict, LocalSyncStatus, OutboxEntry } from '@/lib/offline/repository';

export function LocalSyncSheet({
  visible,
  isSignedIn = true,
  isConnected,
  isSyncing,
  status,
  failedEntries,
  conflicts,
  syncError,
  lookup,
  onClose,
  onRetry,
  onRetryEntry,
  onDiscardEntry,
  onResolveConflict,
  onOpenSettings,
}: {
  visible: boolean;
  isSignedIn?: boolean;
  isConnected: boolean;
  isSyncing: boolean;
  status: LocalSyncStatus;
  failedEntries: readonly OutboxEntry[];
  conflicts: readonly LocalConflict[];
  syncError: string | null;
  lookup?: SyncDisplayLookup;
  onClose: () => void;
  onRetry: () => void;
  onRetryEntry: (localId: string) => void;
  onDiscardEntry?: (localId: string) => void;
  onResolveConflict: (conflictId: string, winner: 'local' | 'cloud') => void;
  onOpenSettings: () => void;
}) {
  const [confirmingDiscardId, setConfirmingDiscardId] = React.useState<string | null>(null);
  const issueCount = failedEntries.length + conflicts.length;
  const hasIssue =
    status.failed > 0 || status.conflicts > 0 || issueCount > 0 || Boolean(syncError);
  const state = !isSignedIn
    ? 'sign-in'
    : hasIssue
      ? 'attention'
      : !isConnected
        ? 'offline'
        : isSyncing
          ? 'syncing'
          : status.accountBalancesPending
            ? 'balances'
            : status.pending > 0
              ? 'pending'
              : 'synced';
  const attentionCount = Math.max(issueCount, status.failed + status.conflicts);
  const copy = {
    'sign-in': {
      title: 'Sign in to sync',
      description:
        'Sign in to connect this device to your cloud account. Changes stay on this device.',
    },
    attention: {
      title: 'Needs attention',
      description:
        attentionCount > 0
          ? `${attentionCount} change${attentionCount === 1 ? '' : 's'} need a retry or decision.`
          : 'Some changes need a retry or decision.',
    },
    offline: {
      title: 'Offline',
      description: 'Changes stay on this device and sync after you reconnect.',
    },
    syncing: {
      title: 'Syncing now',
      description: 'Your latest changes are moving to your cloud account.',
    },
    balances: {
      title: 'Account balances are updating',
      description: 'Run Sync now to retry refreshing account balances.',
    },
    pending: {
      title: 'Changes waiting',
      description: 'Changes are saved on this device and waiting to sync.',
    },
    synced: {
      title: 'Up to date',
      description: 'Your changes are synced across your devices.',
    },
  }[state];
  const StatusIcon =
    state === 'synced'
      ? Check
      : state === 'attention' || state === 'offline'
        ? TriangleAlert
        : History;
  const connection = !isSignedIn ? 'Not signed in' : isConnected ? 'Online' : 'Offline';
  const connectionState = !isSignedIn ? 'neutral' : isConnected ? 'online' : 'offline';
  const lastSynced = status.lastSyncedAt
    ? new Date(status.lastSyncedAt).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Never';
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Local sync"
      className="finance-local-sync-sheet"
    >
      <div className="finance-local-sync">
        <div className="finance-sync-scroll">
          <section className="finance-sync-overview" data-state={state}>
            <span className="finance-sync-overview-icon" aria-hidden="true">
              <StatusIcon size={20} strokeWidth={2} />
            </span>
            <div className="finance-sync-overview-copy">
              <span className="finance-sync-eyebrow">SYNC STATUS</span>
              <Typography as="h3" variant="heading" className="finance-sync-title">
                {copy.title}
              </Typography>
              <Text className="finance-sync-description">{copy.description}</Text>
            </div>
          </section>

          <div className="finance-sync-status-strip">
            <span className="finance-sync-connection" data-state={connectionState}>
              <span aria-hidden="true" />
              {connection}
            </span>
            <Text className="finance-sync-last-synced">Last successful sync: {lastSynced}</Text>
          </div>

          {failedEntries.length > 0 && (
            <section className="finance-sync-issues" aria-label="Failed changes">
              <Typography as="h4" variant="small" className="finance-sync-section-title">
                Failed changes
              </Typography>
              {failedEntries.map((entry) => {
                const formatted = formatFailedChange(entry, lookup);
                const confirming = confirmingDiscardId === entry.localId;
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
                            disabled={isSyncing}
                            onPress={() => setConfirmingDiscardId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={isSyncing}
                            onPress={() => {
                              setConfirmingDiscardId(null);
                              onDiscardEntry?.(entry.localId);
                            }}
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
                          disabled={isSyncing}
                          onPress={() => onRetryEntry(entry.localId)}
                        >
                          Retry
                        </Button>
                        {onDiscardEntry ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="finance-sync-discard-button"
                            disabled={isSyncing}
                            onPress={() => setConfirmingDiscardId(entry.localId)}
                          >
                            Discard change
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {conflicts.length > 0 && (
            <section className="finance-sync-issues" aria-label="Sync conflicts">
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
                        disabled={isSyncing}
                        onPress={() => onResolveConflict(conflict.id, 'local')}
                      >
                        Keep this device
                      </Button>
                      <Button
                        size="sm"
                        disabled={isSyncing}
                        onPress={() => onResolveConflict(conflict.id, 'cloud')}
                      >
                        Use cloud
                      </Button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {!!syncError && (
            <div className="finance-sync-error-banner" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <Text>{syncError}</Text>
            </div>
          )}
        </div>

        <div className="finance-sync-actions">
          <Button size="lg" disabled={!isSignedIn || isSyncing} onPress={onRetry}>
            <History size={17} aria-hidden="true" />
            <Text>{status.failed > 0 ? 'Retry now' : 'Sync now'}</Text>
          </Button>
          <Button variant="outline" onPress={onOpenSettings}>
            Local sync settings
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
