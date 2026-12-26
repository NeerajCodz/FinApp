import {
  getAccountSnapshotTarget,
  hasCompletedAccountSnapshotRepair,
  publishAccountSnapshots,
  type LocalRecord,
} from '../repository';

type AccountPage = {
  latestRevision?: bigint;
  page: readonly LocalRecord[];
  related: readonly LocalRecord[];
  isDone: boolean;
  continueCursor: string;
};

export async function refreshAccountSnapshots(
  userId: string,
  fetchPage: (cursor: string | null) => Promise<AccountPage>,
): Promise<boolean> {
  const target = await getAccountSnapshotTarget(userId);
  if (!target) return false;
  // Hold pages outside SQLite until they form one complete snapshot at the applied revision.
  const pages: AccountPage[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  while (true) {
    const page = await fetchPage(cursor);
    if (page.latestRevision !== target.revision) return false;
    pages.push(page);
    if (page.isDone) return publishAccountSnapshots(userId, target, pages);
    if (!page.continueCursor || cursors.has(page.continueCursor))
      throw new Error('INVALID_SYNC_CURSOR');
    cursors.add(page.continueCursor);
    cursor = page.continueCursor;
  }
}

export async function repairAccountSnapshots(
  userId: string,
  fetchPage: (cursor: string | null) => Promise<AccountPage>,
): Promise<boolean> {
  if (await hasCompletedAccountSnapshotRepair(userId)) return true;
  return refreshAccountSnapshots(userId, fetchPage);
}
