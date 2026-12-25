import { useEffect, useState } from 'react';
import {
  getLocalRecord,
  isRangeCovered,
  readLocal,
  readTransactionRange,
  recordCoverage,
  subscribeLocalData,
  upsertCloudPages,
  readGroupRange,
} from '@/local/repository';
import type {
  CloudPageBatchItem,
  LocalChangeScope,
  LocalEntity,
  LocalRecord,
} from '@/local/repository';

function toCloudPageBatch(
  records: Partial<Record<LocalEntity, readonly LocalRecord[]>>,
): CloudPageBatchItem[] {
  return (Object.entries(records) as [LocalEntity, readonly LocalRecord[] | undefined][]).flatMap(
    ([entityType, items]) => (items?.length ? [{ entityType, records: items }] : []),
  );
}

export function useLocalRecords<T extends LocalRecord>(userId: string | null, type: LocalEntity) {
  const [state, setState] = useState<{ userId: string; data?: T[]; error?: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void readLocal<T>(userId, type).then(
        (data) => {
          if (active && current === request) setState({ userId, data });
        },
        (error: unknown) => {
          if (active && current === request)
            setState((previous) => ({
              userId,
              data: previous?.userId === userId ? previous.data : undefined,
              error: error instanceof Error ? error : new Error('LOCAL_READ_FAILED'),
            }));
        },
      );
    };
    const unsubscribe = subscribeLocalData(userId, refresh, [type]);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, type, attempt]);
  const scopedState = state?.userId === userId ? state : null;
  return {
    data: scopedState?.data,
    error: scopedState?.error,
    loading: !!userId && !scopedState?.data && !scopedState?.error,
    retry: () => setAttempt((current) => current + 1),
  };
}

export function useLocalRecord<T extends LocalRecord>(
  userId: string | null,
  type: LocalEntity,
  id: string | null | undefined,
) {
  const [state, setState] = useState<{ scope: string; data?: T | null; error?: Error } | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  const scope = `${userId ?? ''}:${type}:${id ?? ''}`;
  useEffect(() => {
    if (!userId || !id) return;
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void getLocalRecord<T>(userId, type, id).then(
        (data) => {
          if (active && current === request) setState({ scope, data });
        },
        (error: unknown) => {
          if (active && current === request)
            setState((previous) => ({
              scope,
              data: previous?.scope === scope ? previous.data : undefined,
              error: error instanceof Error ? error : new Error('LOCAL_READ_FAILED'),
            }));
        },
      );
    };
    const unsubscribe = subscribeLocalData(userId, refresh, [type]);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, type, id, scope, attempt]);
  const scopedState = state?.scope === scope ? state : null;
  return {
    data: scopedState?.data,
    error: scopedState?.error,
    loading: !!userId && !!id && scopedState?.data === undefined && !scopedState?.error,
    retry: () => setAttempt((current) => current + 1),
  };
}

export function useLocalScopedRecords<T extends LocalRecord>(
  userId: string | null,
  scopeKey: string | null,
  scopes: readonly LocalChangeScope[],
  load: (userId: string) => Promise<T[]>,
) {
  const [state, setState] = useState<{ scope: string; data?: T[]; error?: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const scopesKey = scopes.join(',');
  const scope = `${userId ?? ''}:${scopeKey ?? ''}`;
  useEffect(() => {
    if (!userId || !scopeKey) return;
    let active = true;
    let request = 0;
    const subscribedScopes = (scopesKey ? scopesKey.split(',') : []) as readonly LocalChangeScope[];
    const refresh = () => {
      const current = ++request;
      void load(userId).then(
        (data) => {
          if (active && current === request) setState({ scope, data });
        },
        (error: unknown) => {
          if (active && current === request)
            setState((previous) => ({
              scope,
              data: previous?.scope === scope ? previous.data : undefined,
              error: error instanceof Error ? error : new Error('LOCAL_READ_FAILED'),
            }));
        },
      );
    };
    const unsubscribe = subscribeLocalData(userId, refresh, subscribedScopes);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, scopeKey, scopesKey, scope, load, attempt]);
  const scopedState = state?.scope === scope ? state : null;
  return {
    data: scopedState?.data,
    error: scopedState?.error,
    loading: !!userId && !!scopeKey && scopedState?.data === undefined && !scopedState?.error,
    retry: () => setAttempt((current) => current + 1),
  };
}

export type CloudRangePage = {
  records: Partial<Record<LocalEntity, readonly LocalRecord[]>>;
  cursor: string | null;
  isDone: boolean;
};
export type FetchCloudRangePage = (args: {
  startAt: number;
  endAt: number;
  cursor: string | null;
}) => Promise<CloudRangePage>;
const rangeRequests = new Map<string, Promise<void>>();

export function useLocalTransactionRange<T extends LocalRecord>(
  userId: string | null,
  startAt: number,
  endAt: number,
  fetchPage?: FetchCloudRangePage,
) {
  const [state, setState] = useState<{
    scope: string;
    data?: T[];
    error?: Error;
    refreshing: boolean;
    covered: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const scope = `${userId ?? ''}:${startAt}:${endAt}`;
  useEffect(() => {
    if (!userId || !Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt >= endAt) return;
    let active = true;
    let request = 0;
    let completed = false;
    const refresh = () => {
      const current = ++request;
      void readTransactionRange<T>(userId, startAt, endAt).then(
        (data) => {
          if (active && current === request)
            setState((previous) => ({
              scope,
              data,
              error: completed ? undefined : previous?.scope === scope ? previous.error : undefined,
              refreshing: previous?.scope === scope ? previous.refreshing : false,
              covered: completed || (previous?.scope === scope ? previous.covered : false),
            }));
        },
        (error: unknown) => {
          if (active && current === request)
            setState((previous) => ({
              scope,
              data: previous?.scope === scope ? previous.data : undefined,
              error: error instanceof Error ? error : new Error('LOCAL_READ_FAILED'),
              refreshing: false,
              covered: previous?.scope === scope ? previous.covered : false,
            }));
        },
      );
    };
    const unsubscribe = subscribeLocalData(userId, refresh, ['transaction', 'rangeCoverage']);
    refresh();
    if (fetchPage) {
      const requestKey = scope;
      const running = rangeRequests.get(requestKey);
      const download =
        running ??
        (async () => {
          if (await isRangeCovered(userId, 'transactions', startAt, endAt)) {
            completed = true;
            if (active) refresh();
            return;
          }
          setState((previous) => ({
            scope,
            data: previous?.scope === scope ? previous.data : undefined,
            error: undefined,
            refreshing: true,
            covered: false,
          }));
          let cursor: string | null = null;
          while (true) {
            const page = await fetchPage({ startAt, endAt, cursor });
            await upsertCloudPages(userId, toCloudPageBatch(page.records));
            if (page.isDone) break;
            if (page.cursor === null || page.cursor === cursor)
              throw new Error('INVALID_SYNC_CURSOR');
            cursor = page.cursor;
          }
          await recordCoverage(userId, 'transactions', startAt, endAt);
        })();
      if (!running) rangeRequests.set(requestKey, download);
      void download.then(
        () => {
          if (rangeRequests.get(requestKey) === download) rangeRequests.delete(requestKey);
          if (active) {
            completed = true;
            refresh();
          }
        },
        (error: unknown) => {
          if (rangeRequests.get(requestKey) === download) rangeRequests.delete(requestKey);
          if (active)
            setState((previous) => ({
              scope,
              data: previous?.scope === scope ? previous.data : undefined,
              error: error instanceof Error ? error : new Error('RANGE_SYNC_FAILED'),
              refreshing: false,
              covered: false,
            }));
        },
      );
    }
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, startAt, endAt, fetchPage, scope, attempt]);
  const scopedState = state?.scope === scope ? state : null;
  return {
    data: scopedState?.data,
    error: scopedState?.error,
    loading: !!userId && !scopedState?.data && !scopedState?.error,
    refreshing: scopedState?.refreshing ?? false,
    covered: scopedState?.covered ?? false,
    retry: () => setAttempt((current) => current + 1),
  };
}

export type FetchCloudGroupRangePage = (args: {
  groupId: string;
  startAt: number;
  endAt: number;
  transactionCursor: string | null;
  settlementCursor: string | null;
}) => Promise<{
  records: Partial<Record<LocalEntity, readonly LocalRecord[]>>;
  transactionCursor: string | null;
  settlementCursor: string | null;
  transactionsDone: boolean;
  settlementsDone: boolean;
}>;

const groupRangeRequests = new Map<string, Promise<void>>();

export function useLocalGroupRange<T extends LocalRecord>(
  userId: string | null,
  groupId: string | null,
  startAt: number,
  endAt: number,
  fetchPage?: FetchCloudGroupRangePage,
) {
  const [state, setState] = useState<{
    scope: string;
    transactions?: T[];
    settlements?: T[];
    error?: Error;
    refreshing: boolean;
    covered: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const scope = `${userId ?? ''}:${groupId ?? ''}:${startAt}:${endAt}`;
  useEffect(() => {
    if (
      !userId ||
      !groupId ||
      !Number.isFinite(startAt) ||
      !Number.isFinite(endAt) ||
      startAt >= endAt
    )
      return;
    let active = true;
    let request = 0;
    let completed = false;
    const refresh = () => {
      const current = ++request;
      void readGroupRange<T>(userId, groupId, startAt, endAt).then(
        ({ transactions, settlements }) => {
          if (active && current === request)
            setState((previous) => ({
              scope,
              transactions,
              settlements,
              error: previous?.scope === scope ? previous.error : undefined,
              refreshing: false,
              covered: completed || (previous?.scope === scope ? previous.covered : false),
            }));
        },
        (error: unknown) => {
          if (active && current === request)
            setState((previous) => ({
              scope,
              transactions: previous?.scope === scope ? previous.transactions : undefined,
              settlements: previous?.scope === scope ? previous.settlements : undefined,
              error: error instanceof Error ? error : new Error('LOCAL_READ_FAILED'),
              refreshing: false,
              covered: previous?.scope === scope ? previous.covered : false,
            }));
        },
      );
    };
    const ensureRange = () => {
      if (!fetchPage) return;
      const requestKey = scope;
      let download = groupRangeRequests.get(requestKey);
      if (!download) {
        download = (async () => {
          const coverage = `group:${groupId}`;
          if (await isRangeCovered(userId, coverage, startAt, endAt)) {
            completed = true;
            if (active)
              setState((previous) => ({
                scope,
                transactions: previous?.scope === scope ? previous.transactions : undefined,
                settlements: previous?.scope === scope ? previous.settlements : undefined,
                error: previous?.scope === scope ? previous.error : undefined,
                refreshing: false,
                covered: true,
              }));
            return;
          }
          setState((previous) => ({
            scope,
            transactions: previous?.scope === scope ? previous.transactions : undefined,
            settlements: previous?.scope === scope ? previous.settlements : undefined,
            error: undefined,
            covered: false,
            refreshing: true,
          }));
          let transactionCursor: string | null = null;
          let settlementCursor: string | null = null;
          let transactionsDone = false;
          let settlementsDone = false;
          while (!transactionsDone || !settlementsDone) {
            const page = await fetchPage({
              groupId,
              startAt,
              endAt,
              transactionCursor,
              settlementCursor,
            });
            await upsertCloudPages(userId, toCloudPageBatch(page.records));
            transactionsDone = page.transactionsDone;
            settlementsDone = page.settlementsDone;
            if (!transactionsDone) {
              if (!page.transactionCursor || page.transactionCursor === transactionCursor)
                throw new Error('INVALID_SYNC_CURSOR');
              transactionCursor = page.transactionCursor;
            }
            if (!settlementsDone) {
              if (!page.settlementCursor || page.settlementCursor === settlementCursor)
                throw new Error('INVALID_SYNC_CURSOR');
              settlementCursor = page.settlementCursor;
            }
          }
          await recordCoverage(userId, coverage, startAt, endAt);
        })();
        groupRangeRequests.set(requestKey, download);
      }
      void download.then(
        () => {
          if (groupRangeRequests.get(requestKey) === download)
            groupRangeRequests.delete(requestKey);
          if (active) {
            completed = true;
            refresh();
          }
        },
        (error: unknown) => {
          if (groupRangeRequests.get(requestKey) === download)
            groupRangeRequests.delete(requestKey);
          if (active)
            setState((previous) => ({
              scope,
              transactions: previous?.scope === scope ? previous.transactions : undefined,
              settlements: previous?.scope === scope ? previous.settlements : undefined,
              error: error instanceof Error ? error : new Error('RANGE_SYNC_FAILED'),
              covered: false,
              refreshing: false,
            }));
        },
      );
    };
    const unsubscribe = subscribeLocalData(userId, () => {
      refresh();
      ensureRange();
    }, ['transaction', 'settlement', 'group', 'rangeCoverage']);
    refresh();
    ensureRange();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, groupId, startAt, endAt, fetchPage, scope, attempt]);
  const scopedState = state?.scope === scope ? state : null;
  return {
    transactions: scopedState?.transactions,
    settlements: scopedState?.settlements,
    error: scopedState?.error,
    loading: !!userId && !!groupId && !scopedState?.transactions && !scopedState?.error,
    refreshing: scopedState?.refreshing ?? false,
    covered: scopedState?.covered ?? false,
    retry: () => setAttempt((current) => current + 1),
  };
}
