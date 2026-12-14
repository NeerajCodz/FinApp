import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SYNC_CONCURRENCY,
  SYNC_ABORTED_ERROR,
  groupSyncConcurrency,
  runWithConcurrency,
} from '../../packages/ui/src/finance/syncConcurrency';

describe('syncConcurrency', () => {
  it('enforces the concurrency bound and preserves result ordering', async () => {
    let active = 0;
    let peak = 0;
    const delays = [30, 5, 25, 10, 20, 15, 5, 1];
    const tasks = delays.map((delay, index) => async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, delay));
      active -= 1;
      return `task-${index}`;
    });

    const results = await runWithConcurrency(tasks, 3);
    expect(peak).toBe(3);
    expect(active).toBe(0);
    expect(results).toEqual(delays.map((_, index) => `task-${index}`));
  });

  it('stops launching new tasks on first error and waits for in-flight tasks to settle before rejecting', async () => {
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    const started: number[] = [];
    let secondSettled = false;

    const tasks = [
      async () => {
        started.push(0);
        return first.promise;
      },
      async () => {
        started.push(1);
        try {
          return await second.promise;
        } finally {
          secondSettled = true;
        }
      },
      async () => {
        started.push(2);
        return 'never-started';
      },
    ];

    const run = runWithConcurrency(tasks, 2);
    await Promise.resolve();
    expect(started).toEqual([0, 1]);

    let rejectedError: unknown;
    const settled = run.catch((error: unknown) => {
      rejectedError = error;
    });

    first.reject(new Error('FIRST_FAILURE'));
    // Give microtasks a chance to run: run must NOT reject until the in-flight second task settles.
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(rejectedError).toBeUndefined();
    expect(secondSettled).toBe(false);

    second.resolve('done');
    await settled;
    expect(secondSettled).toBe(true);
    expect(started).toEqual([0, 1]);
    expect(rejectedError).toBeInstanceOf(Error);
    expect((rejectedError as Error).message).toBe('FIRST_FAILURE');
  });

  it('supports a stop predicate and waits for in-flight tasks before rejecting with SYNC_ABORTED', async () => {
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    const started: number[] = [];
    let stop = false;
    let secondFinished = false;

    const tasks = [
      async () => {
        started.push(0);
        return first.promise;
      },
      async () => {
        started.push(1);
        const value = await second.promise;
        secondFinished = true;
        return value;
      },
      async () => {
        started.push(2);
        return 'unstarted';
      },
    ];

    const run = runWithConcurrency(tasks, 2, () => stop);
    await Promise.resolve();
    expect(started).toEqual([0, 1]);

    stop = true;
    first.resolve('ok-0');
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(started).toEqual([0, 1]);
    expect(secondFinished).toBe(false);

    second.resolve('ok-1');
    await expect(run).rejects.toThrow(SYNC_ABORTED_ERROR);
    expect(secondFinished).toBe(true);
    expect(started).toEqual([0, 1]);
  });

  it('supports AbortSignal and rejects immediately when already aborted', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    let ran = false;
    await expect(
      runWithConcurrency(
        [
          async () => {
            ran = true;
            return 1;
          },
        ],
        2,
        preAborted.signal,
      ),
    ).rejects.toThrow(SYNC_ABORTED_ERROR);
    expect(ran).toBe(false);

    const controller = new AbortController();
    const gate = Promise.withResolvers<void>();
    const started: number[] = [];
    const run = runWithConcurrency(
      [
        async () => {
          started.push(0);
          await gate.promise;
          return 0;
        },
        async () => {
          started.push(1);
          return 1;
        },
      ],
      1,
      controller.signal,
    );
    await Promise.resolve();
    controller.abort();
    gate.resolve();
    await expect(run).rejects.toThrow(SYNC_ABORTED_ERROR);
    expect(started).toEqual([0]);
  });

  it('handles empty task lists, invalid concurrency values, and group concurrency halving', async () => {
    expect(DEFAULT_SYNC_CONCURRENCY).toBe(6);
    expect(groupSyncConcurrency()).toBe(3);
    expect(groupSyncConcurrency(5)).toBe(2);
    expect(groupSyncConcurrency(1)).toBe(1);
    expect(await runWithConcurrency([], 6)).toEqual([]);
    expect(await runWithConcurrency([async () => 'a', async () => 'b'], 0)).toEqual(['a', 'b']);
  });
});
