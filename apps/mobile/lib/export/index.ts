import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  backupArchiveFilename,
  bytesToBase64,
  createFinanceBackupZip,
  type FinanceBackupTables,
} from '@convex/export/archive';

export type ExportTables = FinanceBackupTables;

export type ExportArchiveResult = {
  uri: string;
  filename: string;
};

const EXPORT_DIR_NAME = 'finapp-exports/';
const BACKUP_FILE_PREFIX = 'finapp-backup-';
const BACKUP_FILE_SUFFIX = '.zip';

export async function writeExportBundle(
  tables: FinanceBackupTables,
  date = new Date(),
): Promise<ExportArchiveResult> {
  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory) {
    throw new Error('Cache storage is unavailable on this device.');
  }
  const directory = `${cacheDirectory}${EXPORT_DIR_NAME}`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });

  const existing = (await FileSystem.readDirectoryAsync(directory).catch(() => [])) ?? [];
  await Promise.all(
    existing
      .filter((entry) => entry.startsWith(BACKUP_FILE_PREFIX) && entry.endsWith(BACKUP_FILE_SUFFIX))
      .map((entry) =>
        FileSystem.deleteAsync(`${directory}${entry}`, { idempotent: true }).catch(() => undefined),
      ),
  );

  const filename = backupArchiveFilename(date);
  const uri = `${directory}${filename}`;
  const archiveBytes = createFinanceBackupZip(tables);
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(archiveBytes), {
    encoding: 'base64',
  });
  return { uri, filename };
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
