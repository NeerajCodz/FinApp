import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';

const fileSystem = vi.hoisted(() => ({
  cacheDirectory: 'file:///Cache/',
  makeDirectoryAsync: vi.fn(),
  readDirectoryAsync: vi.fn(),
  deleteAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
}));

const sharing = vi.hoisted(() => ({
  isAvailableAsync: vi.fn(),
  shareAsync: vi.fn(),
}));

vi.mock('expo-file-system/legacy', () => fileSystem);
vi.mock('expo-sharing', () => sharing);

import { csvValue, exportCsv } from '../../apps/mobile/lib/export/csv';
import { shareExportBundle, writeExportBundle } from '../../apps/mobile/lib/export';

const EXPECTED_FILES = [
  'accounts.csv',
  'transactions.csv',
  'categories.csv',
  'groups.csv',
  'settlements.csv',
  'budgets.csv',
  'goals.csv',
  'goal_contributions.csv',
  'recurring_rules.csv',
];

function decodeArchiveFromWrite(callIndex = 0): Map<string, string> {
  const base64 = fileSystem.writeAsStringAsync.mock.calls[callIndex]?.[1] as string;
  const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  const unzipped = unzipSync(bytes);
  return new Map(Object.entries(unzipped).map(([name, content]) => [name, strFromU8(content)]));
}

describe('native privacy data export', () => {
  beforeEach(() => {
    fileSystem.cacheDirectory = 'file:///Cache/';
    fileSystem.makeDirectoryAsync.mockReset().mockResolvedValue(undefined);
    fileSystem.readDirectoryAsync.mockReset().mockResolvedValue([]);
    fileSystem.deleteAsync.mockReset().mockResolvedValue(undefined);
    fileSystem.writeAsStringAsync.mockReset().mockResolvedValue(undefined);
    sharing.isAvailableAsync.mockReset().mockResolvedValue(true);
    sharing.shareAsync.mockReset().mockResolvedValue(undefined);
  });

  it('writes all nine sanitized tables into a dated ZIP archive in cache storage and cleans stale backups', async () => {
    fileSystem.readDirectoryAsync.mockResolvedValue([
      'finapp-backup-2026-01-01.zip',
      'unrelated.txt',
    ]);

    const result = await writeExportBundle(
      {
        accounts: [{ name: 'Cash', secret: 'private-key' }],
        transactions: [
          { title: 'Lunch', amountMinor: 1250n },
          { title: 'Refund', amountMinor: -500n, note: 'Adjusted' },
        ],
        categories: [{ name: 'Food' }],
        groups: [{ name: 'Weekend', token: 'invite-token' }],
        settlements: [{ amountMinor: 500n, session: 'auth-session' }],
        budgets: [{ name: 'Groceries', limitMinor: 50000n, accessToken: 'strip-me' }],
        goals: [{ name: 'Emergency', targetMinor: 100000n, refreshToken: 'strip-me' }],
        goal_contributions: [{ goalId: 'goal-1', amountMinor: 2500n }],
        recurring_rules: [{ title: 'Rent', amountMinor: 150000n, cadence: 'monthly' }],
      },
      new Date('2026-12-13T12:00:00.000Z'),
    );

    expect(result).toEqual({
      filename: 'finapp-backup-2026-12-13.zip',
      uri: 'file:///Cache/finapp-exports/finapp-backup-2026-12-13.zip',
    });
    expect(fileSystem.makeDirectoryAsync).toHaveBeenCalledWith('file:///Cache/finapp-exports/', {
      intermediates: true,
    });
    expect(fileSystem.deleteAsync).toHaveBeenCalledTimes(1);
    expect(fileSystem.deleteAsync).toHaveBeenCalledWith(
      'file:///Cache/finapp-exports/finapp-backup-2026-01-01.zip',
      { idempotent: true },
    );
    expect(fileSystem.writeAsStringAsync).toHaveBeenCalledWith(result.uri, expect.any(String), {
      encoding: 'base64',
    });

    const archive = decodeArchiveFromWrite();
    expect([...archive.keys()]).toEqual(EXPECTED_FILES);
    expect(archive.get('transactions.csv')).toBe(
      'title,amountMinor,note\nLunch,1250,\nRefund,-500,Adjusted',
    );
    expect(archive.get('accounts.csv')).toContain('Cash');
    expect(archive.get('accounts.csv')).not.toContain('private-key');
    expect(archive.get('groups.csv')).not.toContain('invite-token');
    expect(archive.get('settlements.csv')).not.toContain('auth-session');
    expect(archive.get('budgets.csv')).toBe('name,limitMinor\nGroceries,50000');
    expect(archive.get('goals.csv')).toBe('name,targetMinor\nEmergency,100000');
    expect(archive.get('goal_contributions.csv')).toBe('goalId,amountMinor\ngoal-1,2500');
    expect(archive.get('recurring_rules.csv')).toBe(
      'title,amountMinor,cadence\nRent,150000,monthly',
    );
  });

  it('formats bigints without n suffix, computes union of keys across rows, and neutralizes formulas', () => {
    expect(csvValue(1250n)).toBe('1250');
    expect(csvValue(-500n)).toBe('-500');
    expect(csvValue(-100)).toBe('-100');
    expect(csvValue('-100.25')).toBe('-100.25');
    expect(csvValue('-1+1')).toBe("'-1+1");

    const unionCsv = exportCsv([
      { id: '1', title: 'Coffee' },
      { id: '2', title: 'Dinner', merchant: 'Bistro' },
      { id: '3', title: 'Taxi', note: 'Airport', amountMinor: -2500n },
    ]);
    expect(unionCsv).toBe(
      'id,title,merchant,note,amountMinor\n1,Coffee,,,\n2,Dinner,Bistro,,\n3,Taxi,,Airport,-2500',
    );

    const directCsv = exportCsv([
      {
        id: 'g1',
        name: '=1+1',
        plus: '+1+1',
        minusFormula: '-1+1',
        note: '@SUM(1,1)',
        tabFormula: '\t=1+1',
        crFormula: '\r=1+1',
        spacedFormula: '  =1+1',
        negativeNumber: -42.5,
        negativeBigInt: -500n,
        negativeNumericString: '-12.34',
        '=headerFormula': 'ok',
      },
    ]);

    expect(directCsv).toContain("'=headerFormula");
    expect(directCsv).toContain("'=1+1");
    expect(directCsv).toContain("'+1+1");
    expect(directCsv).toContain("'-1+1");
    expect(directCsv).toContain(`"'@SUM(1,1)"`);
    expect(directCsv).toContain("'\t=1+1");
    expect(directCsv).toContain(`"'\r=1+1"`);
    expect(directCsv).toContain("'  =1+1");
    expect(directCsv).toContain(',-42.5,-500,-12.34,');
  });

  it('checks share availability before writing and hands off the ZIP archive to expo-sharing', async () => {
    const emptyTables = {
      accounts: [],
      transactions: [],
      categories: [],
      groups: [],
      settlements: [],
      budgets: [],
      goals: [],
      goal_contributions: [],
      recurring_rules: [],
    };

    const archive = await shareExportBundle(emptyTables, new Date('2026-12-13T00:00:00.000Z'));
    expect(archive.filename).toBe('finapp-backup-2026-12-13.zip');
    expect(sharing.isAvailableAsync).toHaveBeenCalledTimes(1);
    expect(sharing.shareAsync).toHaveBeenCalledWith(archive.uri, {
      mimeType: 'application/zip',
      UTI: 'public.zip-archive',
      dialogTitle: 'Export Finapp backup',
    });

    fileSystem.writeAsStringAsync.mockClear();
    sharing.shareAsync.mockClear();
    sharing.isAvailableAsync.mockResolvedValue(false);

    await expect(shareExportBundle(emptyTables)).rejects.toThrow(
      'Sharing isn’t available on this device.',
    );
    expect(fileSystem.writeAsStringAsync).not.toHaveBeenCalled();
    expect(sharing.shareAsync).not.toHaveBeenCalled();
  });
});
