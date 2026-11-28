import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000001',
}));
import {
  createOutboxEntry,
  nextRetryDelay,
  markConflict,
} from '../../apps/mobile/local/outbox/queue';
import { deserializeLocalValue } from '../../apps/mobile/local/serialization';
import { exportCsv } from '../../apps/mobile/lib/export/csv';
import { nextPushReadRetryDelay, retryPushRead } from '../../apps/mobile/local/push-read-retry';

describe('offline financial safety', () => {
  it('round trips arbitrary-precision amounts and numeric-looking text', () => {
    const amountMinor = 900719925474099312345n;
    const entry = createOutboxEntry('transaction.create', { amountMinor, title: '100n' }, 'm-1');
    const payload = deserializeLocalValue<{ amountMinor: bigint; title: string }>(entry.payload);
    expect(payload).toEqual({ amountMinor, title: '100n' });
  });
  it('round trips line item amounts nested in queued payloads', () => {
    const items = [
      { id: 'a', title: 'Starters', amountMinor: 20000n, participantIds: ['u1'] },
      { id: 'b', title: '5n', amountMinor: 30000n, quantity: 2 },
    ];
    const entry = createOutboxEntry('group.updateExpense', { amountMinor: 50000n, items }, 'm-2');
    expect(deserializeLocalValue<{ items: typeof items }>(entry.payload).items).toEqual(items);
  });
  it('uses the bounded retry schedule after transient cloud failures', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(nextRetryDelay)).toEqual([
      1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 30_000,
    ]);
  });

  it('bounds push-read retries and stops when its owner is no longer active', async () => {
    const attempts: number[] = [];
    const waits: number[] = [];
    await expect(
      retryPushRead(
        async () => {
          attempts.push(1);
          throw new Error('offline');
        },
        () => true,
        async (delay) => {
          waits.push(delay);
        },
      ),
    ).rejects.toThrow('offline');
    expect(attempts).toHaveLength(3);
    expect(waits).toEqual([500, 1_000]);

    let laterAttempts = 0;
    await expect(
      retryPushRead(
        async () => {
          laterAttempts++;
        },
        () => true,
        async () => {},
      ),
    ).resolves.toBe(true);
    expect(laterAttempts).toBe(1);
    let active = true;
    let cancelledAttempts = 0;
    const marked = await retryPushRead(
      async () => {
        cancelledAttempts++;
        throw new Error('offline');
      },
      () => active,
      async () => {
        active = false;
      },
    );
    expect(marked).toBe(false);
    expect(cancelledAttempts).toBe(1);
  });
  it('backs off re-armed push-read batches to a bounded delay', () => {
    expect([0, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000].map(nextPushReadRetryDelay)).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ]);
  });
  it('surfaces financial conflicts for review', () => {
    expect(markConflict('amountMinor')).toEqual({
      status: 'conflict',
      reason: 'amountMinor',
      action: 'Review changes',
    });
  });
  it('exports safe CSV data', () => {
    expect(exportCsv([{ amountMinor: 100n, title: 'Lunch' }])).toContain('100n,Lunch');
  });
  it('quotes CSV cells containing commas, quotes, and line breaks', () => {
    expect(exportCsv([{ title: 'A,\r\n"B"' }])).toBe('title\n"A,\r\n""B"""');
  });
});
