import { beforeEach, describe, expect, it, vi } from 'vitest';

const fileSystem = vi.hoisted(() => ({
  documentUri: 'file:///Documents/',
  directories: new Set<string>(),
  createDirectory: vi.fn(),
  writeFile: vi.fn(),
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
  }
  class MockFile {
    readonly uri: string;
    constructor(...uris: (string | { uri: string })[]) {
      this.uri = joinUri(...uris);
    }
    write(content: string | Uint8Array) {
      fileSystem.writeFile(this.uri, content);
    }
  }
  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      get document() {
        return new MockDirectory(fileSystem.documentUri);
      },
    },
  };
});

import { csvValue, exportCsv } from '../../apps/mobile/lib/export/csv';
import { writeExportBundle } from '../../apps/mobile/lib/export';

describe('native privacy data export', () => {
  beforeEach(() => {
    fileSystem.directories.clear();
    fileSystem.createDirectory.mockReset();
    fileSystem.writeFile.mockReset();
  });

  it('writes locally available records to five sanitized CSV files', async () => {
    const directory = await writeExportBundle({
      accounts: [{ name: 'Cash', secret: 'private-key' }],
      transactions: [{ title: 'Lunch', amountMinor: 1250n }],
      categories: [{ name: 'Food' }],
      groups: [{ name: 'Weekend', token: 'invite-token' }],
      settlements: [{ amountMinor: 500n, session: 'auth-session' }],
    });

    expect(directory).toBe('file:///Documents/finapp-export/');
    expect(fileSystem.createDirectory).toHaveBeenCalledWith(directory, {
      intermediates: true,
      idempotent: true,
    });
    const writtenFiles = new Map(
      fileSystem.writeFile.mock.calls.map(([path, content]) => [path, content]),
    );
    expect([...writtenFiles.keys()]).toEqual([
      `${directory}accounts.csv`,
      `${directory}transactions.csv`,
      `${directory}categories.csv`,
      `${directory}groups.csv`,
      `${directory}settlements.csv`,
    ]);
    expect(writtenFiles.get(`${directory}transactions.csv`)).toContain('Lunch');
    expect(writtenFiles.get(`${directory}transactions.csv`)).toContain('1250n');
    expect(writtenFiles.get(`${directory}accounts.csv`)).toContain('Cash');
    expect(writtenFiles.get(`${directory}accounts.csv`)).not.toContain('private-key');
    expect(writtenFiles.get(`${directory}groups.csv`)).not.toContain('invite-token');
    expect(writtenFiles.get(`${directory}settlements.csv`)).not.toContain('auth-session');
  });

  it('succeeds on repeated exports when finapp-export already exists', async () => {
    const tables = {
      accounts: [{ name: 'Cash' }],
      transactions: [{ title: 'Coffee', amountMinor: 450n }],
      categories: [{ name: 'Food' }],
      groups: [],
      settlements: [],
    };

    const first = await writeExportBundle(tables);
    const second = await writeExportBundle(tables);

    expect(first).toBe('file:///Documents/finapp-export/');
    expect(second).toBe('file:///Documents/finapp-export/');
    expect(fileSystem.createDirectory).toHaveBeenNthCalledWith(1, first, {
      intermediates: true,
      idempotent: true,
    });
    expect(fileSystem.createDirectory).toHaveBeenNthCalledWith(2, second, {
      intermediates: true,
      idempotent: true,
    });
  });

  it('neutralizes formula-prefixed cells and headers while preserving negative numbers', async () => {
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
    expect(directCsv).toContain(',-42.5,-500n,-12.34,');

    expect(csvValue(-100)).toBe('-100');
    expect(csvValue(-100n)).toBe('-100n');
    expect(csvValue('-100.25')).toBe('-100.25');
    expect(csvValue('-1+1')).toBe("'-1+1");

    const directory = await writeExportBundle({
      accounts: [{ id: 'acc-1', name: '=1+1' }],
      transactions: [{ id: 'tx-1', title: '=1+1', merchant: '+1+1', amountMinor: -250n }],
      categories: [{ id: 'cat-1', name: '\t=1+1' }],
      groups: [{ id: 'grp-1', name: '=1+1', description: '@SUM(1,1)' }],
      settlements: [{ id: 'set-1', note: '-1+1', amountMinor: 500n }],
    });

    const writtenFiles = new Map(
      fileSystem.writeFile.mock.calls.map(([path, content]) => [path, content]),
    );
    expect(writtenFiles.get(`${directory}accounts.csv`)).toBe("id,name\nacc-1,'=1+1");
    expect(writtenFiles.get(`${directory}transactions.csv`)).toBe(
      "id,title,merchant,amountMinor\ntx-1,'=1+1,'+1+1,-250n",
    );
    expect(writtenFiles.get(`${directory}categories.csv`)).toBe("id,name\ncat-1,'\t=1+1");
    expect(writtenFiles.get(`${directory}groups.csv`)).toBe(
      `id,name,description\ngrp-1,'=1+1,"'@SUM(1,1)"`,
    );
    expect(writtenFiles.get(`${directory}settlements.csv`)).toBe(
      "id,note,amountMinor\nset-1,'-1+1,500n",
    );
  });
});
