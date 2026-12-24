import {
  hasCompletedAccountSnapshotRepair,
  markAccountSnapshotRepairCompleted,
  upsertCloudPages,
  type LocalRecord,
} from '../repository';

type AccountPage = {
  page: readonly LocalRecord[];
  related: readonly LocalRecord[];
  isDone: boolean;
  continueCursor: string;
};

export async function refreshAccountSnapshots(
  userId: string,
  fetchPage: (cursor: string | null) => Promise<AccountPage>,
): Promise<boolean> {
  let cursor: string | null = null;
  let complete = true;
  while (true) {
    const page = await fetchPage(cursor);
    if (
      !(await upsertCloudPages(userId, [
        { entityType: 'account', records: page.page },
        { entityType: 'accountMember', records: page.related },
      ]))
    ) {
      complete = false;
    }
    if (page.isDone) return complete;
    if (!page.continueCursor || page.continueCursor === cursor)
      throw new Error('INVALID_SYNC_CURSOR');
    cursor = page.continueCursor;
  }
}

export async function repairAccountSnapshots(
  userId: string,
  fetchPage: (cursor: string | null) => Promise<AccountPage>,
): Promise<void> {
  if (await hasCompletedAccountSnapshotRepair(userId)) return;
  if (await refreshAccountSnapshots(userId, fetchPage))
    await markAccountSnapshotRepairCompleted(userId);
}
