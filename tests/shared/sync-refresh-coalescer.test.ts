import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSyncStatusRefreshCoalescer } from '../../packages/ui/src/finance/syncRefreshCoalescer';

describe('createSyncStatusRefreshCoalescer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces a burst of schedule calls into a single trailing-edge refresh', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => {});
    const coalescer = createSyncStatusRefreshCoalescer(run, 50);

    for (let index = 0; index < 50; index += 1) {
      coalescer.schedule();
    }
    expect(run).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(49);
    expect(run).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);

    coalescer.dispose();
  });

  it('enforces single-flight execution and runs one trailing refresh for in-flight notifications', async () => {
    vi.useFakeTimers();
    let active = 0;
    let maxActive = 0;
    const resolvers: Array<() => void> = [];
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          resolvers.push(() => {
            active -= 1;
            resolve();
          });
        }),
    );
    const coalescer = createSyncStatusRefreshCoalescer(run, 50);

    // Immediate run on mount/user change.
    coalescer.runNow();
    expect(run).toHaveBeenCalledTimes(1);
    expect(maxActive).toBe(1);

    // Notifications arriving while the first refresh is in flight must not overlap.
    coalescer.schedule();
    coalescer.schedule();
    coalescer.schedule();
    await vi.advanceTimersByTimeAsync(200);
    expect(run).toHaveBeenCalledTimes(1);

    // Completing the first refresh arms one trailing refresh.
    resolvers.shift()!();
    await Promise.resolve();
    await Promise.resolve();
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(50);
    expect(run).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);

    resolvers.shift()!();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);
    expect(run).toHaveBeenCalledTimes(2);

    coalescer.dispose();
  });

  it('cancels pending timers and suppresses post-dispose trailing refreshes on dispose', async () => {
    vi.useFakeTimers();
    const { promise, resolve } = Promise.withResolvers<void>();
    const run = vi.fn(() => promise);
    const coalescer = createSyncStatusRefreshCoalescer(run, 50);

    coalescer.runNow();
    coalescer.schedule();
    coalescer.dispose();

    resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);
    expect(run).toHaveBeenCalledTimes(1);

    // Also verify cancelling a pending idle timer before it fires.
    const idleRun = vi.fn(async () => {});
    const idleCoalescer = createSyncStatusRefreshCoalescer(idleRun, 50);
    idleCoalescer.schedule();
    idleCoalescer.dispose();
    await vi.advanceTimersByTimeAsync(200);
    expect(idleRun).not.toHaveBeenCalled();
  });

  it('releases the single-flight lock if a refresh rejects', async () => {
    vi.useFakeTimers();
    const run = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('STORAGE_BUSY'))
      .mockResolvedValueOnce(undefined);
    const coalescer = createSyncStatusRefreshCoalescer(run, 50);

    coalescer.runNow();
    coalescer.schedule();
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(50);

    expect(run).toHaveBeenCalledTimes(2);
    coalescer.dispose();
  });
});
