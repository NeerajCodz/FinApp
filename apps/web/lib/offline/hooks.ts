'use client';

import React from 'react';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { useBrowserSync } from './BrowserSyncProvider';
import {
  isTransactionRangeCovered,
  readLocal,
  recordTransactionRangeCoverage,
  subscribeLocalData,
  type LocalEntity,
  type LocalRecord,
  type LocalSyncWindow,
} from './repository';

const DAY_MS = 86_400_000;

type LocalSnapshot<T> = {
  userId: string | null;
  entityType: LocalEntity;
  records: T[];
  loading: boolean;
  error: string | null;
};

export function useLocalRecords<T extends LocalRecord = LocalRecord>(
  entityType: LocalEntity,
): {
  records: T[];
  loading: boolean;
  error: string | null;
  retry: () => void;
} {
  const { userId } = useBrowserSync();
  const [snapshot, setSnapshot] = React.useState<LocalSnapshot<T> | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!userId) {
      setSnapshot({ userId: null, entityType, records: [], loading: false, error: null });
      return;
    }
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void readLocal<T>(userId, entityType)
        .then((records) => {
          if (active && current === request)
            setSnapshot({ userId, entityType, records, loading: false, error: null });
        })
        .catch((error: unknown) => {
          if (active && current === request)
            setSnapshot({
              userId,
              entityType,
              records: [],
              loading: false,
              error: describeSyncError(error, describeSyncError('LOCAL_STORAGE_FAILED')),
            });
        });
    };
    const unsubscribe = subscribeLocalData(userId, refresh, [entityType]);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [attempt, entityType, userId]);

  const retry = React.useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  const visible = snapshot?.userId === userId && snapshot.entityType === entityType;
  return {
    records: visible ? snapshot.records : [],
    loading: Boolean(userId) && (!visible || snapshot.loading),
    error: visible ? snapshot.error : null,
    retry,
  };
}

export type WebTransactionRangeState = {
  loading: boolean;
  refreshing: boolean;
  covered: boolean;
  offlineTruncated: boolean;
  error: string | null;
  retry: () => void;
};

type RangeHookSnapshot = {
  scope: string;
  loading: boolean;
  refreshing: boolean;
  covered: boolean;
  offlineTruncated: boolean;
  error: string | null;
};

export function isRangeWithinSyncWindow(
  startAt: number,
  syncWindow: LocalSyncWindow,
  now = Date.now(),
): boolean {
  if (syncWindow === 'all') return true;
  return startAt >= now - syncWindow * DAY_MS;
}

export function useWebTransactionRange(
  startAt: number,
  endAt: number,
  options?: { enabled?: boolean; now?: number },
): WebTransactionRangeState {
  const { userId, isConnected, syncWindow, fetchTransactionRange } = useBrowserSync();
  const enabled = options?.enabled ?? true;
  const referenceNow = options?.now;
  const valid =
    enabled &&
    Boolean(userId) &&
    Number.isFinite(startAt) &&
    Number.isFinite(endAt) &&
    startAt < endAt;
  const scope = valid ? `${userId}:${startAt}:${endAt}:${syncWindow}` : '';
  const [state, setState] = React.useState<RangeHookSnapshot | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!valid || !userId) return;
    let active = true;

    const run = async () => {
      const withinWindow = isRangeWithinSyncWindow(startAt, syncWindow, referenceNow ?? Date.now());
      if (withinWindow) {
        if (active) {
          setState({
            scope,
            loading: false,
            refreshing: false,
            covered: true,
            offlineTruncated: false,
            error: null,
          });
        }
        return;
      }

      const alreadyCovered = await isTransactionRangeCovered(userId, startAt, endAt).catch(
        () => false,
      );
      if (!active) return;

      if (alreadyCovered) {
        setState({
          scope,
          loading: false,
          refreshing: false,
          covered: true,
          offlineTruncated: false,
          error: null,
        });
        return;
      }

      if (!isConnected) {
        setState({
          scope,
          loading: false,
          refreshing: false,
          covered: false,
          offlineTruncated: true,
          error: null,
        });
        return;
      }

      setState({
        scope,
        loading: false,
        refreshing: true,
        covered: false,
        offlineTruncated: false,
        error: null,
      });

      try {
        await fetchTransactionRange(startAt, endAt);
        await recordTransactionRangeCoverage(userId, startAt, endAt).catch(() => undefined);
        if (active) {
          setState({
            scope,
            loading: false,
            refreshing: false,
            covered: true,
            offlineTruncated: false,
            error: null,
          });
        }
      } catch (cause: unknown) {
        if (active) {
          setState({
            scope,
            loading: false,
            refreshing: false,
            covered: false,
            offlineTruncated: false,
            error: describeSyncError(cause, 'Could not load transactions for this period.'),
          });
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [
    attempt,
    endAt,
    fetchTransactionRange,
    isConnected,
    referenceNow,
    scope,
    startAt,
    syncWindow,
    userId,
    valid,
  ]);

  const retry = React.useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  if (!valid) {
    return {
      loading: false,
      refreshing: false,
      covered: false,
      offlineTruncated: false,
      error: null,
      retry,
    };
  }

  const scoped = state?.scope === scope ? state : null;
  if (!scoped) {
    const withinWindow = isRangeWithinSyncWindow(startAt, syncWindow, referenceNow ?? Date.now());
    return {
      loading: !withinWindow,
      refreshing: false,
      covered: withinWindow,
      offlineTruncated: !withinWindow && !isConnected,
      error: null,
      retry,
    };
  }

  return {
    loading: scoped.loading,
    refreshing: scoped.refreshing,
    covered: scoped.covered,
    offlineTruncated: scoped.offlineTruncated,
    error: scoped.error,
    retry,
  };
}
