import { strToU8, zipSync } from 'fflate';
import { exportCsv } from './csv';
import { exportTables } from './domain';

export const FINANCE_BACKUP_TABLE_ORDER = [
  'accounts',
  'transactions',
  'categories',
  'groups',
  'settlements',
  'budgets',
  'goals',
  'goal_contributions',
  'recurring_rules',
] as const;

export type FinanceBackupTableName = (typeof FINANCE_BACKUP_TABLE_ORDER)[number];

export type FinanceBackupTables = Record<
  FinanceBackupTableName,
  readonly Record<string, unknown>[]
>;

export type ZipFile = { name: string; content: string };

export function backupArchiveFilename(date = new Date()): string {
  const stamp = date.toISOString().slice(0, 10);
  return `finapp-backup-${stamp}.zip`;
}

export function financeBackupFiles(tables: FinanceBackupTables): readonly ZipFile[] {
  const safeTables = exportTables(tables);
  return FINANCE_BACKUP_TABLE_ORDER.map((name) => ({
    name: `${name}.csv`,
    content: exportCsv(safeTables[name] ?? []),
  }));
}

export function createZip(files: readonly ZipFile[]): Uint8Array {
  const entries = Object.fromEntries(files.map(({ name, content }) => [name, strToU8(content)]));
  return zipSync(entries, { level: 0 });
}

export function createFinanceBackupZip(tables: FinanceBackupTables): Uint8Array {
  return createZip(financeBackupFiles(tables));
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    output += BASE64_ALPHABET[(triple >> 18) & 63];
    output += BASE64_ALPHABET[(triple >> 12) & 63];
    output += index + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : '=';
    output += index + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : '=';
  }
  return output;
}
