import { describe, expect, it } from 'vitest';
import {
  buildActivityTimelineItems,
  filterActivityTimeline,
} from '../../apps/mobile/lib/activityTimeline';
import { recordIndex } from '../../apps/mobile/lib/ledger';
import type { LocalRecord } from '../../apps/mobile/local/repository';

const londonMidnight = Date.UTC(2026, 5, 12, 23);
const accounts = recordIndex([
  { id: 'local-bank', _id: 'cloud-bank', name: 'Everyday%20Bank', includeInAnalytics: false },
  { id: 'local-card', _id: 'cloud-card', name: 'Travel Card' },
]);
const categories = recordIndex([{ id: 'local-food', _id: 'cloud-food', name: 'Food', icon: '🍜' }]);
const scope = {
  startAt: londonMidnight - 3_600_000,
  endAt: londonMidnight + 3_600_000,
  accountId: 'all',
  categoryId: 'all',
  currency: 'GBP',
  type: 'all',
  query: '',
  accounts,
  categories,
} as const;
const base = {
  accountId: 'cloud-bank',
  categoryId: 'cloud-food',
  amountMinor: 4800n,
  currency: 'GBP',
  status: 'posted',
  type: 'expense',
  occurredAt: londonMidnight,
} as const;

function transaction(id: string, overrides: LocalRecord = {}): LocalRecord {
  return { ...base, id, title: id, ...overrides };
}

describe('mobile Activity timeline', () => {
  it('keeps ledger accounts excluded from analytics visible without mixing currencies or crossing the range end', () => {
    const rows = filterActivityTimeline(
      [
        transaction('start', { occurredAt: scope.startAt }),
        transaction('end', { occurredAt: scope.endAt }),
        transaction('foreign', { currency: 'USD' }),
        transaction('deleted', { deletedAt: scope.startAt }),
        transaction('refund', { type: 'refund' }),
      ],
      scope,
    );
    expect(rows.map((row) => row.id)).toEqual(['refund', 'start']);
    expect(
      filterActivityTimeline(
        rows.map((row) => row.record),
        { ...scope, type: 'refund' },
      ).map((row) => row.id),
    ).toEqual(['refund']);
  });

  it('matches a transfer using a local destination filter and destination name or note', () => {
    const records = [
      transaction('transfer', {
        type: 'transfer',
        categoryId: undefined,
        transferAccountId: 'cloud-card',
        note: 'Holiday float',
      }),
      transaction('not-a-transfer', { transferAccountId: 'cloud-card', note: 'Holiday float' }),
    ];
    for (const query of ['Travel Card', 'holiday float']) {
      const rows = filterActivityTimeline(records, { ...scope, accountId: 'local-card', query });
      expect(rows.map((row) => row.id)).toEqual(['transfer']);
      expect(buildActivityTimelineItems(rows, 'Europe/London')[0]).toMatchObject({
        category: 'Transfer',
        account: 'Everyday Bank',
      });
    }
  });

  it('sorts newest first, groups by the profile day, and labels pending and voided items', () => {
    const rows = filterActivityTimeline(
      [
        transaction('old', { occurredAt: londonMidnight - 60_000, status: 'voided' }),
        transaction('group', { groupId: 'group-1', occurredAt: londonMidnight + 60_000 }),
        transaction('new', { status: 'pending', hasTime: true }),
      ],
      { ...scope, categoryId: 'local-food' },
    );
    const items = buildActivityTimelineItems(rows, 'Europe/London');
    expect(items.map((item) => item.id)).toEqual(['group', 'new', 'old']);
    expect(items[0]?.day).toBe(items[1]?.day);
    expect(items[2]?.day).not.toBe(items[1]?.day);
    expect(items[1]).toMatchObject({
      status: 'Pending',
      category: 'Food',
      account: 'Everyday Bank',
    });
    expect(items[1]?.subtitle).toContain(
      new Intl.DateTimeFormat(undefined, { timeZone: 'Europe/London', timeStyle: 'short' }).format(
        londonMidnight,
      ),
    );
    expect(items[2]?.status).toBe('Voided');
    expect(
      filterActivityTimeline(
        rows.map((row) => row.record),
        { ...scope, type: 'group' },
      ).map((row) => row.id),
    ).toEqual(['group']);
  });
});
