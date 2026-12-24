import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';

const fileSystem = vi.hoisted(() => ({
  cacheUri: 'file:///Cache/',
  directories: new Set<string>(),
  existingEntries: [] as string[],
  createDirectory: vi.fn(),
  deleteFile: vi.fn(),
  writeFile: vi.fn(),
}));

const sharing = vi.hoisted(() => ({
  isAvailableAsync: vi.fn(),
  shareAsync: vi.fn(),
}));

function joinUri(...parts: (string | { uri: string })[]): string {
  return parts
    .map((part) => (typeof part === 'string' ? part : part.uri))
    .reduce((acc, segment) => {
      if (!acc) return segment;
      return `${acc.replace(/\/+$/, '')}/${segment.replace(/^\/+/, '')}`;
    }, '');
}

vi.mock('expo-file-system', () => {
  class MockFile {
    readonly uri: string;
    constructor(...uris: (string | { uri: string })[]) {
      this.uri = joinUri(...uris);
    }
    get name(): string {
      const normalized = this.uri.replace(/\/+$/, '');
      return normalized.slice(normalized.lastIndexOf('/') + 1);
    }
    write(content: string | Uint8Array) {
      fileSystem.writeFile(this.uri, content);
    }
    delete() {
      fileSystem.deleteFile(this.uri);
    }
  }
  class MockDirectory {
    readonly uri: string;
    constructor(...uris: (string | { uri: string })[]) {
      const joined = joinUri(...uris);
      this.uri = joined.endsWith('/') ? joined : `${joined}/`;
    }
    get exists() {
      return fileSystem.directories.has(this.uri);
    }
    create(options?: { intermediates?: boolean; idempotent?: boolean }) {
      fileSystem.createDirectory(this.uri, options);
      if (fileSystem.directories.has(this.uri) && !options?.idempotent) {
        throw new Error('DIRECTORY_ALREADY_EXISTS');
      }
      fileSystem.directories.add(this.uri);
    }
    list() {
      return fileSystem.existingEntries.map((entry) => new MockFile(this.uri, entry));
    }
  }
  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      get cache() {
        return new MockDirectory(fileSystem.cacheUri);
      },
    },
  };
});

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
  const bytes = fileSystem.writeFile.mock.calls[callIndex]?.[1] as Uint8Array;
  const unzipped = unzipSync(bytes);
  return new Map(Object.entries(unzipped).map(([name, content]) => [name, strFromU8(content)]));
}

describe('native privacy data export', () => {
  beforeEach(() => {
    fileSystem.directories.clear();
    fileSystem.cacheUri = 'file:///Cache/';
    fileSystem.existingEntries = [];
    fileSystem.createDirectory.mockReset();
    fileSystem.deleteFile.mockReset();
    fileSystem.writeFile.mockReset();
    sharing.isAvailableAsync.mockReset().mockResolvedValue(true);
    sharing.shareAsync.mockReset().mockResolvedValue(undefined);
  });

  it('writes all nine sanitized tables into a dated ZIP archive in cache storage and cleans stale backups', async () => {
    fileSystem.existingEntries = ['finapp-backup-2026-01-01.zip', 'unrelated.txt'];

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
    expect(fileSystem.createDirectory).toHaveBeenCalledWith('file:///Cache/finapp-exports/', {
      intermediates: true,
      idempotent: true,
    });
    expect(fileSystem.deleteFile).toHaveBeenCalledTimes(1);
    expect(fileSystem.deleteFile).toHaveBeenCalledWith(
      'file:///Cache/finapp-exports/finapp-backup-2026-01-01.zip',
    );
    expect(fileSystem.writeFile).toHaveBeenCalledWith(result.uri, expect.any(Uint8Array));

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

  it('writes a second archive when the export directory already exists', async () => {
    const date = new Date('2026-12-13T12:00:00.000Z');
    const tables = {
      accounts: [{ name: 'Cash' }],
      transactions: [],
      categories: [],
      groups: [],
      settlements: [],
      budgets: [],
      goals: [],
      goal_contributions: [],
      recurring_rules: [],
    };
    const first = await writeExportBundle(tables, date);
    const second = await writeExportBundle({ ...tables, accounts: [{ name: 'Checking' }] }, date);

    expect(second).toEqual(first);
    expect(decodeArchiveFromWrite(1).get('accounts.csv')).toBe('name\nChecking');
  });

  it('formats bigints, includes columns from every row, and neutralizes formulas', () => {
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

    fileSystem.writeFile.mockClear();
    sharing.shareAsync.mockClear();
    sharing.isAvailableAsync.mockResolvedValue(false);

    await expect(shareExportBundle(emptyTables)).rejects.toThrow(
      'Sharing isn’t available on this device.',
    );
    expect(fileSystem.writeFile).not.toHaveBeenCalled();
    expect(sharing.shareAsync).not.toHaveBeenCalled();
  });
});
