import { Directory, File, Paths } from 'expo-file-system';
import { exportTables } from '../../../../convex/export/domain';
import { exportCsv } from './csv';
export type ExportTables = {
  transactions: Record<string, unknown>[];
  accounts: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  groups: Record<string, unknown>[];
  settlements: Record<string, unknown>[];
};

export async function writeExportBundle(tables: ExportTables): Promise<string> {
  const exportDir = new Directory(Paths.document, 'finapp-export');
  exportDir.create({ intermediates: true, idempotent: true });
  const safeTables = exportTables(tables);
  const tableOrder = ['accounts', 'transactions', 'categories', 'groups', 'settlements'] as const;
  for (const name of tableOrder)
    new File(exportDir, `${name}.csv`).write(exportCsv(safeTables[name] ?? []));
  return exportDir.uri.endsWith('/') ? exportDir.uri : `${exportDir.uri}/`;
}
