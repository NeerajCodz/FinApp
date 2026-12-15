export const DEFAULT_SYNC_CONCURRENCY = 6;
export const SYNC_ABORTED_ERROR = 'SYNC_ABORTED';

export type SyncStopSignal = (() => boolean) | AbortSignal;

function normalizeConcurrency(concurrency: number): number {
  if (concurrency === Infinity) return Infinity;
  if (!Number.isFinite(concurrency) || concurrency < 1) return 1;
  return Math.floor(concurrency);
}

/**
 * Each group range fetch runs transaction and settlement range queries concurrently,
 * so group-level fan-out is halved to keep total in-flight RPCs within `concurrency`.
 */
export function groupSyncConcurrency(concurrency: number = DEFAULT_SYNC_CONCURRENCY): number {
  const normalized = normalizeConcurrency(concurrency);
  if (normalized === Infinity) return Infinity;
  return Math.max(1, Math.floor(normalized / 2));
}

function toStopPredicate(shouldStop?: SyncStopSignal): () => boolean {
  if (!shouldStop) return () => false;
  if (typeof shouldStop === 'function') return shouldStop;
  return () => shouldStop.aborted;
}

/**
 * Runs async tasks through a bounded worker pool while preserving result order.
 *
 * When any task rejects or `shouldStop` triggers, no further tasks are started,
 * already-started tasks are awaited via `Promise.allSettled`, and the first error
 * (or `SYNC_ABORTED`) is thrown so callers never observe dangling background work.
 */
export async function runWithConcurrency<T>(
  tasks: readonly (() => Promise<T>)[],
  concurrency: number = DEFAULT_SYNC_CONCURRENCY,
  shouldStop?: SyncStopSignal,
): Promise<T[]> {
  if (tasks.length === 0) return [];

  const isStopped = toStopPredicate(shouldStop);
  if (isStopped()) throw new Error(SYNC_ABORTED_ERROR);

  const normalized = normalizeConcurrency(concurrency);
  const workerCount = Math.min(tasks.length, normalized);
  const results = new Array<T>(tasks.length);

  let nextIndex = 0;
  let hasError = false;
  let firstError: unknown;
  let aborted = false;

  const worker = async () => {
    while (true) {
      if (hasError) return;
      if (nextIndex >= tasks.length) return;
      if (isStopped()) {
        aborted = true;
        return;
      }
      const index = nextIndex;
      nextIndex += 1;
      const task = tasks[index];
      if (!task) return;
      try {
        results[index] = await task();
      } catch (error) {
        if (!hasError) {
          hasError = true;
          firstError = error;
        }
        return;
      }
    }
  };

  const workers = Array.from({ length: workerCount }, () => worker());
  await Promise.allSettled(workers);

  if (hasError) throw firstError;
  if (aborted) throw new Error(SYNC_ABORTED_ERROR);
  return results;
}
