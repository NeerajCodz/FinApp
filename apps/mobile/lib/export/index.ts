import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  backupArchiveFilename,
  createFinanceBackupZip,
  type FinanceBackupTables,
} from '@convex/export/archive';

export type ExportTables = FinanceBackupTables;

export type ExportArchiveResult = {
  uri: string;
  filename: string;
};

const EXPORT_DIR_NAME = 'finapp-exports';
const BACKUP_FILE_PREFIX = 'finapp-backup-';
const BACKUP_FILE_SUFFIX = '.zip';

export async function writeExportBundle(
  tables: FinanceBackupTables,
  date = new Date(),
): Promise<ExportArchiveResult> {
  const cacheDirectory = Paths.cache;
  if (!cacheDirectory?.uri) {
    throw new Error('Cache storage is unavailable on this device.');
  }
  const directory = new Directory(cacheDirectory, EXPORT_DIR_NAME);
  directory.create({ intermediates: true, idempotent: true });

  let existing: (Directory | File)[];
  try {
    existing = directory.list();
  } catch {
    existing = [];
  }
  for (const entry of existing) {
    if (
      entry instanceof File &&
      entry.name.startsWith(BACKUP_FILE_PREFIX) &&
      entry.name.endsWith(BACKUP_FILE_SUFFIX)
    ) {
      try {
        entry.delete();
      } catch {
        // Best-effort cleanup of stale backup archives.
      }
    }
  }

  const filename = backupArchiveFilename(date);
  const file = new File(directory, filename);
  const archiveBytes = createFinanceBackupZip(tables);
  file.write(archiveBytes);
  return { uri: file.uri, filename };
}

export async function shareExportBundle(
  tables: FinanceBackupTables,
  date = new Date(),
): Promise<ExportArchiveResult> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Sharing isn’t available on this device.');
  }
  const archive = await writeExportBundle(tables, date);
  await Sharing.shareAsync(archive.uri, {
    mimeType: 'application/zip',
    UTI: 'public.zip-archive',
    dialogTitle: 'Export Finapp backup',
  });
  return archive;
}
