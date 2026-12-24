import { csvValue, exportCsv } from '@convex/export/csv';
import {
  backupArchiveFilename,
  createFinanceBackupZip,
  createZip,
  financeBackupFiles,
  type FinanceBackupTables,
  type ZipFile,
} from '@convex/export/archive';

export {
  backupArchiveFilename,
  createFinanceBackupZip,
  createZip,
  csvValue,
  exportCsv,
  financeBackupFiles,
  type FinanceBackupTables,
  type ZipFile,
};

export function downloadFinanceBackup(tables: FinanceBackupTables, date = new Date()): string {
  const filename = backupArchiveFilename(date);
  const bytes = createFinanceBackupZip(tables);
  const archive = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(archive);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return filename;
}
