export const DEFAULT_SYNC_REFRESH_DELAY_MS = 50;

export type SyncRefreshCoalescer = {
  /** Runs a refresh immediately when idle, or marks a trailing refresh if one is already running. */
  runNow: () => void;
  /** Coalesces notifications into at most one trailing-edge refresh without overlapping runs. */
  schedule: () => void;
  /** Cancels any pending trailing timer and prevents future runs after unmount or scope change. */
  dispose: () => void;
};

export function createSyncStatusRefreshCoalescer(
  run: () => Promise<void>,
  delayMs = DEFAULT_SYNC_REFRESH_DELAY_MS,
): SyncRefreshCoalescer {
  let disposed = false;
  let inFlight = false;
  let pendingTrailing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const armTrailingTimer = () => {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      execute();
    }, delayMs);
  };

  const execute = () => {
    if (disposed) return;
    if (inFlight) {
      pendingTrailing = true;
      return;
    }
    clearTimer();
    inFlight = true;
    pendingTrailing = false;
    let task: Promise<void>;
    try {
      task = Promise.resolve(run());
    } catch {
      task = Promise.resolve();
    }
    void task
      .catch(() => {
        /* Callers handle refresh errors; never leave the single-flight lock wedged. */
      })
      .finally(() => {
        inFlight = false;
        if (disposed) {
          pendingTrailing = false;
          clearTimer();
          return;
        }
        if (pendingTrailing) {
          pendingTrailing = false;
          armTrailingTimer();
        }
      });
  };

  return {
    runNow() {
      if (disposed) return;
      clearTimer();
      execute();
    },
    schedule() {
      if (disposed) return;
      if (inFlight) {
        pendingTrailing = true;
        return;
      }
      armTrailingTimer();
    },
    dispose() {
      disposed = true;
      pendingTrailing = false;
      clearTimer();
    },
  };
}
