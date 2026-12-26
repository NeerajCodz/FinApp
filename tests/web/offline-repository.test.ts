import { describe, expect, it, vi } from 'vitest';
import { openWebDatabase, WEB_DATABASE_NAME } from '../../apps/web/lib/offline/database';
import * as repository from '../../apps/web/lib/offline/repository';
import type { OutboxEntry } from '../../apps/web/lib/offline/repository';
import { projectAccountBalanceDeltas } from '../../packages/ui/src/finance/accountBalances';
import { MAX_TRANSIENT_RETRIES, syncOutbox } from '../../apps/web/lib/offline/sync';
import { projectGroupBalances } from '../../convex/splits/domain';
import {
  planExpenseDelete,
  planExpenseUpdate,
  planSettlementRemoval,
  type QueuedWritePlan,
} from '../../packages/ui/src/finance/groupExpenseOutbox';

const userA = 'user-a';
const userB = 'user-b';
const outboxIdFor = async (userId: string, clientMutationId: string) =>
  (await repository.listOutbox(userId)).find(
    (entry) => entry.clientMutationId === clientMutationId,
  )!.localId;

describe('browser offline repository', () => {
  it('persists an optimistic transaction and exactly one matching outbox entry', async () => {
    const id = await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { id: 'txn-local-1', amount: '00125.50', type: 'expense' },
      { amount: '00125.50', type: 'expense' },
      { clientMutationId: 'mutation-1' },
    );

    expect(await repository.getLocalRecord(userA, 'transaction', id)).toMatchObject({
      id,
      clientId: id,
      amount: '00125.50',
      type: 'expense',
    });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    const entries = await repository.listOutbox(userA);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      clientMutationId: 'mutation-1',
      recordId: id,
      operation: 'transaction.create',
      status: 'pending',
      payload: { clientMutationId: 'mutation-1', clientId: id, amount: '00125.50' },
    });
    expect(entries[0]!.localId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect((await repository.readLocal(userA, 'transaction'))[0]).toMatchObject({
      amount: '00125.50',
      id: id,
    });
    expect(await repository.readLocal(userB, 'transaction')).toEqual([]);
    expect(await repository.listOutbox(userB)).toEqual([]);
  });
  it('retries a colliding generated record ID without replacing the existing record', async () => {
    const collidedId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const selectedId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const outboxId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.update',
      { id: collidedId, amount: 'old' },
      {},
      { recordId: collidedId, clientMutationId: 'existing-record' },
    );
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce(collidedId)
      .mockReturnValueOnce(outboxId)
      .mockReturnValueOnce(selectedId);

    const insertedId = await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { amount: 'new' },
      { amount: 'new' },
      { clientMutationId: 'collision-retry' },
    );
    vi.restoreAllMocks();

    expect(insertedId).toBe(selectedId);
    expect(await repository.getLocalRecord(userA, 'transaction', collidedId)).toMatchObject({
      amount: 'old',
    });
    expect(await repository.getLocalRecord(userA, 'transaction', selectedId)).toMatchObject({
      id: selectedId,
      clientId: selectedId,
      amount: 'new',
    });
  });

  it('uses cloud clientId identity unless an existing cloud mapping takes precedence', async () => {
    const clientId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await repository.upsertCloudPage(userA, 'account', [
      { _id: 'cloud-account-client-id', clientId, name: 'Stable identity' },
    ]);
    expect(await repository.getLocalRecord(userA, 'account', clientId)).toMatchObject({
      id: clientId,
      _id: 'cloud-account-client-id',
      cloudId: 'cloud-account-client-id',
    });
    expect(await repository.getMappedCloudId(userA, 'account', clientId)).toBe(
      'cloud-account-client-id',
    );

    const mappedId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    await repository.commitLocalWrite(
      userA,
      'account',
      'account.update',
      { id: mappedId, name: 'Mapped account' },
      {},
      { recordId: mappedId, clientMutationId: 'mapped-account' },
    );
    await repository.markSynced(
      userA,
      await outboxIdFor(userA, 'mapped-account'),
      'account',
      mappedId,
      {
        serverId: 'cloud-account-mapped',
        revision: '1',
        updatedAt: 1,
      },
    );
    await repository.upsertCloudPage(userA, 'account', [
      {
        _id: 'cloud-account-mapped',
        clientId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        name: 'Mapped account',
      },
    ]);
    expect(await repository.getLocalRecord(userA, 'account', mappedId)).toMatchObject({
      id: mappedId,
      _id: 'cloud-account-mapped',
    });
    expect(
      await repository.getLocalRecord(userA, 'account', 'ffffffff-ffff-4fff-8fff-ffffffffffff'),
    ).toBeNull();
  });
  it('publishes an independent balance without mistaking pending account metadata for a conflict', async () => {
    const userId = 'user-account-metadata-and-balance';
    const account = {
      _id: 'account',
      name: 'Checking',
      includeInNetWorth: true,
      openingBalanceMinor: 100n,
      balanceMinor: 125n,
      balanceStatus: 'ready',
      updatedAt: 1,
    };
    await repository.applyCloudChanges(userId, [], 'revision:1');
    await repository.publishAccountSnapshot(userId, 1n, [account]);
    await repository.commitLocalWrite(
      userId,
      'account',
      'account.update',
      { ...account, name: 'Local name', openingBalanceMinor: 110n },
      { name: 'Local name', openingBalanceMinor: 110n },
      { recordId: 'account', clientMutationId: 'pending-account-snapshot' },
    );
    await repository.applyCloudChanges(
      userId,
      [{ entityType: 'account', documentId: 'account', revision: 2n, updatedAt: 2 }],
      'revision:2',
    );
    expect(await repository.readLocal(userId, 'account')).toMatchObject([
      { name: 'Local name', balanceStatus: 'pending_sync' },
    ]);
    expect(await repository.getSyncState(userId)).toMatchObject({ accountSnapshotRevision: 2n });
    expect(await repository.publishAccountSnapshot(userId, 1n, [account])).toBe(false);
    await repository.publishAccountSnapshot(userId, 2n, [{ ...account, balanceMinor: 150n }]);
    expect(await repository.readLocal(userId, 'account')).toMatchObject([
      { name: 'Local name', openingBalanceMinor: 110n, balanceMinor: 160n, balanceStatus: 'ready' },
    ]);
    expect(await repository.readConflicts(userId)).toEqual([]);

    const edited = { ...account, name: 'Remote name', balanceMinor: 180n, updatedAt: 3 };
    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'account',
          documentId: 'account',
          revision: 3n,
          updatedAt: 3,
          document: edited,
        },
      ],
      'revision:3',
    );
    await repository.publishAccountSnapshot(userId, 3n, [edited]);
    const conflicts = await repository.readConflicts(userId);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ cloudRecord: { name: 'Remote name' } });
    expect(await repository.readLocal(userId, 'account')).toMatchObject([
      { name: 'Local name', balanceMinor: 190n, balanceStatus: 'ready' },
    ]);
    await repository.resolveConflict(userId, conflicts[0]!.id, 'cloud');
    expect(await repository.readLocal(userId, 'account')).toMatchObject([
      { name: 'Remote name', balanceMinor: 180n, balanceStatus: 'ready' },
    ]);
  });

  it('keeps newer range pages from replacing pending transactions', async () => {
    const userId = 'user-skipped-transaction-range';
    await repository.upsertCloudPage(userId, 'transaction', [
      { _id: 'transaction', accountId: 'visible', updatedAt: 1 },
    ]);
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.update',
      { id: 'transaction', accountId: 'excluded' },
      {},
      { recordId: 'transaction', clientMutationId: 'pending-transaction-range' },
    );
    expect(
      await repository.upsertCloudPage(
        userId,
        'transaction',
        [{ _id: 'transaction', accountId: 'visible', updatedAt: Date.now() + 60_000 }],
        { skipLocalWrites: true },
      ),
    ).toBe(false);
    expect(await repository.getLocalRecord(userId, 'transaction', 'transaction')).toMatchObject({
      accountId: 'excluded',
    });
  });

  it('keeps the latest transaction projection and settles only the matching queued edit', async () => {
    const userId = 'user-multiple-tx-edits';
    const transaction = {
      _id: 'transaction',
      accountId: 'checking',
      status: 'posted',
      type: 'expense',
      amountMinor: 10n,
      updatedAt: 1,
    };
    await repository.upsertCloudPage(userId, 'transaction', [transaction]);
    const now = vi.spyOn(Date, 'now').mockReturnValue(10);
    try {
      for (const [clientMutationId, amountMinor] of [
        ['first', 20n],
        ['second', 30n],
      ] as const) {
        await repository.commitLocalWrite(
          userId,
          'transaction',
          'transaction.update',
          { ...transaction, amountMinor },
          { amountMinor },
          { recordId: 'transaction', clientMutationId },
        );
      }
    } finally {
      now.mockRestore();
    }
    expect(
      (await repository.listActiveOutbox(userId)).map((entry) => entry.clientMutationId),
    ).toEqual(['first', 'second']);
    const deltas = async () =>
      projectAccountBalanceDeltas(await repository.readLocal(userId, 'transaction'));
    expect(await deltas()).toEqual(new Map([['checking', -20n]]));

    await repository.markSynced(
      userId,
      await outboxIdFor(userId, 'first'),
      'transaction',
      'transaction',
      { serverId: 'transaction', revision: '2', updatedAt: 2 },
    );
    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'transaction',
          revision: 2n,
          updatedAt: 2,
          clientMutationId: 'first',
          document: { ...transaction, amountMinor: 20n, updatedAt: 2 },
        },
      ],
      'revision:2',
    );
    expect(await deltas()).toEqual(new Map([['checking', -10n]]));
    expect(await repository.listActiveOutbox(userId)).toMatchObject([
      { clientMutationId: 'second' },
    ]);
    const [optimistic] = await repository.readLocal(userId, 'transaction');
    expect(optimistic).toMatchObject({ amountMinor: 30n, balanceBaseline: { amountMinor: 20n } });

    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'transaction',
          revision: 3n,
          updatedAt: 3,
          clientMutationId: 'second',
          document: { ...transaction, amountMinor: 30n, updatedAt: 3 },
        },
      ],
      'revision:3',
    );
    expect(await repository.listActiveOutbox(userId)).toEqual([]);
    expect(await repository.readConflicts(userId)).toEqual([]);
    expect(await deltas()).toEqual(new Map());
  });

  it('rolls back an archived category’s transaction side write without losing a pending edit', async () => {
    const userId = 'user-category-archive-rollback';
    const category = { _id: 'category', name: 'Food', updatedAt: 1 };
    const transaction = {
      _id: 'transaction',
      accountId: 'checking',
      categoryId: 'category',
      status: 'posted',
      type: 'expense',
      amountMinor: 10n,
      updatedAt: 1,
    };
    await repository.upsertCloudPage(userId, 'category', [category]);
    await repository.upsertCloudPage(userId, 'transaction', [transaction]);
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.update',
      { ...transaction, amountMinor: 20n },
      {},
      { recordId: 'transaction', clientMutationId: 'edit' },
    );
    const archive = (clientMutationId: string) =>
      repository.commitLocalWrite(
        userId,
        'category',
        'category.archive',
        { ...category, archivedAt: 2 },
        { categoryId: 'category', deleteTransactions: true },
        {
          recordId: 'category',
          clientMutationId,
          relatedRecords: [
            {
              entityType: 'transaction',
              record: { ...transaction, amountMinor: 20n, deletedAt: 2 },
            },
          ],
        },
      );
    const deltas = async () =>
      projectAccountBalanceDeltas(await repository.readLocal(userId, 'transaction'));

    await archive('failed-archive');
    expect(await deltas()).toEqual(new Map([['checking', 10n]]));
    const failed = await outboxIdFor(userId, 'failed-archive');
    await repository.updateOutboxStatus(userId, failed, 'failed', 1);
    await repository.discardFailedEntry(userId, failed);
    expect(await deltas()).toEqual(new Map([['checking', -10n]]));
    expect(await repository.getLocalRecord(userId, 'category', 'category')).not.toHaveProperty(
      'archivedAt',
    );

    await archive('successful-archive');
    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'transaction',
          revision: 2n,
          updatedAt: 2,
          clientMutationId: 'edit',
          document: { ...transaction, amountMinor: 20n, updatedAt: 2 },
        },
        {
          entityType: 'transaction',
          documentId: 'transaction',
          revision: 3n,
          updatedAt: 3,
          document: {
            ...transaction,
            amountMinor: 20n,
            deletedAt: 3,
            trashedWith: 'category:category',
            updatedAt: 3,
          },
        },
        {
          entityType: 'category',
          documentId: 'category',
          revision: 4n,
          updatedAt: 3,
          clientMutationId: 'successful-archive',
          document: { ...category, archivedAt: 3, updatedAt: 3 },
        },
      ],
      'revision:4',
    );
    expect(await repository.getLocalRecord(userId, 'transaction', 'transaction')).toMatchObject({
      deletedAt: 3,
    });
    expect(await repository.listActiveOutbox(userId)).toEqual([]);
    expect(await repository.readConflicts(userId)).toEqual([]);
    expect(await deltas()).toEqual(new Map());
  });

  it('reconciles confirmed group splits with optimistic rows when the range is fetched again', async () => {
    const userId = 'user-split-reconciliation';
    const clientId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const transaction = {
      id: clientId,
      groupId: 'cloud-group',
      amountMinor: 100n,
      currency: 'USD',
      type: 'expense',
      status: 'posted',
    };
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'group.addExpense',
      transaction,
      {},
      {
        clientMutationId: 'split-reconciliation',
        recordId: clientId,
        relatedRecords: [
          {
            entityType: 'expensePayer',
            record: {
              transactionId: clientId,
              userId: 'alice',
              memberId: 'alice',
              amountMinor: 100n,
            },
          },
          {
            entityType: 'expenseParticipant',
            record: {
              transactionId: clientId,
              userId: 'alice',
              memberId: 'alice',
              amountMinor: 40n,
            },
          },
          {
            entityType: 'expenseParticipant',
            record: { transactionId: clientId, userId: 'bob', memberId: 'bob', amountMinor: 60n },
          },
        ],
      },
    );
    await repository.markSynced(
      userId,
      await outboxIdFor(userId, 'split-reconciliation'),
      'transaction',
      clientId,
      {
        serverId: 'cloud-transaction',
        revision: '1',
        updatedAt: Date.now(),
      },
    );
    await repository.upsertCloudPage(userId, 'expensePayer', [
      {
        _id: 'cloud-payer',
        transactionId: 'cloud-transaction',
        userId: 'alice',
        amountMinor: 100n,
      },
    ]);
    await repository.upsertCloudPage(userId, 'expenseParticipant', [
      { _id: 'cloud-alice', transactionId: 'cloud-transaction', userId: 'alice', amountMinor: 40n },
      { _id: 'cloud-bob', transactionId: 'cloud-transaction', userId: 'bob', amountMinor: 60n },
    ]);
    const payers = await repository.readLocal(userId, 'expensePayer');
    const participants = await repository.readLocal(userId, 'expenseParticipant');
    expect(payers).toHaveLength(1);
    expect(participants).toHaveLength(2);
    expect(
      projectGroupBalances(
        { _id: 'cloud-group', currency: 'USD' },
        await repository.readLocal(userId, 'transaction'),
        payers,
        participants,
        [],
      ).balances,
    ).toEqual({ alice: 60n, bob: -60n });
  });
  it('uses cloud clientId identity for incremental cloud changes', async () => {
    const clientId = '12121212-1212-4121-8121-121212121212';
    await repository.applyCloudChanges(
      userA,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-change-transaction',
          revision: 1n,
          updatedAt: 10,
          document: { clientId, title: 'Incremental identity' },
        },
      ],
      'cursor-1',
    );
    expect(await repository.getLocalRecord(userA, 'transaction', clientId)).toMatchObject({
      id: clientId,
      _id: 'cloud-change-transaction',
      cloudId: 'cloud-change-transaction',
      title: 'Incremental identity',
    });
  });

  it('retries only the selected failed outbox entry and clears its error', async () => {
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { id: 'txn-retry-target' },
      { title: 'Target' },
      { clientMutationId: 'retry-target' },
    );
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { id: 'txn-retry-sibling' },
      { title: 'Sibling' },
      { clientMutationId: 'retry-sibling' },
    );

    const targetOutboxId = await outboxIdFor(userA, 'retry-target');
    const siblingOutboxId = await outboxIdFor(userA, 'retry-sibling');
    await repository.updateOutboxStatus(
      userA,
      targetOutboxId,
      'failed',
      2,
      Date.now() + 60_000,
      'Temporary network failure.',
    );
    await repository.updateOutboxStatus(
      userA,
      siblingOutboxId,
      'failed',
      1,
      Date.now() + 60_000,
      'Keep this failure.',
    );

    await repository.retryFailedEntry(userA, targetOutboxId);

    const entries = await repository.listOutbox(userA);
    expect(entries.find((entry) => entry.localId === targetOutboxId)).toMatchObject({
      status: 'pending',
      retryCount: 2,
      nextRetryAt: undefined,
      lastError: undefined,
    });
    expect(entries.find((entry) => entry.localId === siblingOutboxId)).toMatchObject({
      status: 'failed',
      lastError: 'Keep this failure.',
    });
  });
  it('persists split payer and participant records with the transaction', async () => {
    const requestedTransactionId = 'split-local';
    const participants = [
      { userId: userA, amountMinor: 1_000n, method: 'exact' },
      { userId: userB, amountMinor: 1_000n, method: 'exact' },
    ];

    const transactionId = await repository.commitLocalWrite(
      userA,
      'transaction',
      'group.addExpense',
      { id: requestedTransactionId, groupId: 'group-local', amountMinor: 2_000n, type: 'expense' },
      { groupId: 'group-local', amountMinor: 2_000n, participants },
      {
        clientMutationId: 'split-mutation',
        relatedRecords: [
          {
            entityType: 'expensePayer',
            record: {
              transactionId: requestedTransactionId,
              userId: userA,
              memberId: userA,
              amountMinor: 2_000n,
            },
          },
          ...participants.map((participant) => ({
            entityType: 'expenseParticipant' as const,
            record: {
              transactionId: requestedTransactionId,
              userId: participant.userId,
              memberId: participant.userId,
              amountMinor: participant.amountMinor,
              method: participant.method,
            },
          })),
        ],
      },
    );

    expect(
      await repository.getLocalRecord(userA, 'expensePayer', `${transactionId}:${userA}`),
    ).toMatchObject({ transactionId, memberId: userA, amountMinor: 2_000n });
    expect(
      await repository.getLocalRecord(userA, 'expenseParticipant', `${transactionId}:${userB}`),
    ).toMatchObject({ transactionId, memberId: userB, amountMinor: 1_000n, method: 'exact' });
    expect(await repository.listOutbox(userA)).toHaveLength(1);
  });

  it('round-trips bigint values without coercing numeric-looking strings', async () => {
    const id = await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { id: 'txn-bigint', amountMinor: 12_500n, externalReference: '0012500' },
      { amountMinor: 12_500n, externalReference: '0012500' },
      { clientMutationId: 'bigint-round-trip' },
    );

    await expect(repository.getLocalRecord(userA, 'transaction', id)).resolves.toMatchObject({
      amountMinor: 12_500n,
      externalReference: '0012500',
    });
    expect(typeof (await repository.getLocalRecord(userA, 'transaction', id))?.amountMinor).toBe(
      'bigint',
    );
  });

  it('does not replay a receipted outbox mutation twice', async () => {
    const id = await repository.commitLocalWrite(
      userA,
      'account',
      'account.create',
      { id: 'account-replay', name: 'Reserve' },
      { name: 'Reserve' },
      { clientMutationId: 'replay-once' },
    );
    const sent: string[] = [];
    const send = async (entry: OutboxEntry) => {
      sent.push(entry.clientMutationId);
      return { serverId: 'cloud-reserve', revision: '1', updatedAt: 1_700_000_000_001 };
    };

    await syncOutbox(userA, send);
    await syncOutbox(userA, send);

    expect(sent).toEqual(['replay-once']);
    expect(await repository.getMappedCloudId(userA, 'account', id)).toBe('cloud-reserve');
    expect(await repository.listOutbox(userA)).toMatchObject([{ status: 'synced' }]);
  });

  it('replays a child expense only after its parent group ID is mapped', async () => {
    const groupId = await repository.commitLocalWrite(
      userA,
      'group',
      'group.create',
      { id: 'group-local', name: 'Trip' },
      { id: 'group-local', name: 'Trip' },
      { clientMutationId: 'create-group' },
    );
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'group.addExpense',
      { id: 'expense-local', groupId, amountMinor: 2_500n },
      { groupId, amountMinor: 2_500n },
      {
        clientMutationId: 'add-group-expense',
        dependencies: [`group:${groupId}`],
      },
    );
    const sent: OutboxEntry[] = [];
    const receipts = new Map([
      ['group.create', 'cloud-group'],
      ['group.addExpense', 'cloud-expense'],
    ]);

    await syncOutbox(userA, async (entry) => {
      sent.push(entry);
      return {
        serverId: receipts.get(entry.operation)!,
        revision: '1',
        updatedAt: 1_700_000_000_002,
      };
    });

    expect(sent.map((entry) => entry.operation)).toEqual(['group.create', 'group.addExpense']);
    expect(sent[1]?.payload.groupId).toBe('cloud-group');
    expect(sent[1]?.dependencies).toEqual([]);
  });

  it('isolates records, pending writes, and cloud acknowledgements by user', async () => {
    const localId = await repository.commitLocalWrite(
      userA,
      'account',
      'account.create',
      { id: 'account-local', name: 'Checking' },
      { name: 'Checking' },
      { clientMutationId: 'account-mutation' },
    );

    await repository.markSynced(
      userA,
      await outboxIdFor(userA, 'account-mutation'),
      'account',
      localId,
      {
        serverId: 'cloud-account',
        revision: '17',
        updatedAt: 1_700_000_000_000,
      },
    );

    expect(await repository.getLocalRecord(userB, 'account', localId)).toBeNull();
    expect(await repository.getMappedCloudId(userA, 'account', localId)).toBe('cloud-account');
    expect(await repository.getMappedCloudId(userB, 'account', localId)).toBeNull();
    expect(await repository.listOutbox(userA)).toMatchObject([{ status: 'synced' }]);
    expect(await repository.listOutbox(userB)).toEqual([]);
  });

  it('applies cloud changes and preserves both sides of a local/cloud conflict', async () => {
    const localId = await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { id: 'txn-local', amount: '12', memo: 'Original' },
      { amount: '12' },
      { clientMutationId: 'txn-original' },
    );
    await repository.markSynced(
      userA,
      await outboxIdFor(userA, 'txn-original'),
      'transaction',
      localId,
      {
        serverId: 'cloud-txn',
        revision: '8',
        updatedAt: 10,
      },
    );
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.update',
      { id: localId, amount: '12', memo: 'Local edit' },
      { amount: '12', memo: 'Local edit' },
      { clientMutationId: 'txn-mutation' },
    );
    await repository.applyCloudChanges(
      userA,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-txn',
          revision: 9n,
          updatedAt: 1,
          document: { amount: '1200', memo: 'Cloud edit' },
        },
        {
          entityType: 'account',
          documentId: 'cloud-account-from-feed',
          revision: '10',
          updatedAt: 2,
          document: { name: 'Feed account', balance: '0007' },
        },
      ],
      'cursor-10',
    );

    expect(await repository.getLocalRecord(userA, 'transaction', localId)).toMatchObject({
      amount: '12',
      memo: 'Local edit',
    });
    expect(await repository.readLocal(userA, 'account')).toMatchObject([
      { id: 'cloud-account-from-feed', balance: '0007', name: 'Feed account' },
    ]);
    expect(await repository.getSyncCursor(userA)).toBe('cursor-10');
    expect(await repository.getLocalSyncStatus(userA)).toMatchObject({ conflicts: 1 });
    expect((await repository.listOutbox(userA)).map((entry) => entry.status).sort()).toEqual([
      'conflict',
      'synced',
    ]);

    const [conflict] = await repository.readConflicts(userA);
    expect(conflict).toMatchObject({
      entityType: 'transaction',
      recordId: localId,
      localRecord: { amount: '12', memo: 'Local edit' },
      cloudRecord: { amount: '1200', memo: 'Cloud edit', _id: 'cloud-txn' },
    });
    expect(await repository.readConflicts(userB)).toEqual([]);

    await repository.resolveConflict(userA, conflict.id, 'cloud');
    expect(await repository.getLocalRecord(userA, 'transaction', localId)).toMatchObject({
      amount: '1200',
      memo: 'Cloud edit',
    });
    expect(await repository.readConflicts(userA)).toEqual([]);
    expect((await repository.listOutbox(userA)).map((entry) => entry.status).sort()).toEqual([
      'synced',
      'synced',
    ]);
  });

  it('clears only the selected user’s local records and queued work', async () => {
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { id: 'txn-a', amount: '5' },
      {},
      { clientMutationId: 'mutation-a' },
    );
    const transactionB = await repository.commitLocalWrite(
      userB,
      'transaction',
      'transaction.create',
      { id: 'txn-b', amount: '9' },
      {},
      { clientMutationId: 'mutation-b' },
    );
    const accountA = await repository.commitLocalWrite(
      userA,
      'account',
      'account.create',
      { id: 'account-a', name: 'A' },
      {},
      { clientMutationId: 'account-mutation-a' },
    );
    await repository.markSynced(
      userA,
      await outboxIdFor(userA, 'account-mutation-a'),
      'account',
      accountA,
      {
        serverId: 'cloud-account-a',
        revision: '1',
        updatedAt: 10,
      },
    );
    const accountB = await repository.commitLocalWrite(
      userB,
      'account',
      'account.create',
      { id: 'account-b', name: 'B' },
      {},
      { clientMutationId: 'account-mutation-b' },
    );
    await repository.markSynced(
      userB,
      await outboxIdFor(userB, 'account-mutation-b'),
      'account',
      accountB,
      {
        serverId: 'cloud-account-b',
        revision: '2',
        updatedAt: 20,
      },
    );

    await repository.clearLocalData(userA);

    expect(await repository.readLocal(userA, 'transaction')).toEqual([]);
    expect(await repository.listOutbox(userA)).toEqual([]);
    expect(await repository.readLocal(userB, 'transaction')).toMatchObject([
      { id: transactionB, amount: '9' },
    ]);
    expect((await repository.listOutbox(userB)).map((entry) => entry.status).sort()).toEqual([
      'pending',
      'synced',
    ]);
    expect(await repository.getMappedCloudId(userA, 'account', accountA)).toBeNull();
    expect(await repository.getMappedCloudId(userB, 'account', accountB)).toBe('cloud-account-b');
  });

  it('tracks complete group ranges per user and removes coverage with local data', async () => {
    await repository.recordGroupRangeCoverage(userA, 'group-a', 0, 1_000);

    await expect(repository.isGroupRangeCovered(userA, 'group-a', 100, 900)).resolves.toBe(true);
    await expect(repository.isRangeCovered(userA, 'group:group-a', 100, 900)).resolves.toBe(true);
    await expect(repository.isGroupRangeCovered(userA, 'group-a', -1, 1_000)).resolves.toBe(false);
    await expect(repository.isGroupRangeCovered(userA, 'group-b', 100, 900)).resolves.toBe(false);
    await expect(repository.isGroupRangeCovered(userB, 'group-a', 100, 900)).resolves.toBe(false);

    await repository.clearLocalData(userA);

    await expect(repository.isGroupRangeCovered(userA, 'group-a', 100, 900)).resolves.toBe(false);
  });

  it('supports generic range coverage, verified per-scope pull watermarks, and per-user clearing', async () => {
    let now = Date.UTC(2026, 2, 15, 10, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const baseTime = now;

      const thirtyDays = 30 * 86_400_000;
      const startAt = baseTime - thirtyDays;
      const endAt = baseTime + 1;

      await repository.recordRangeCoverage(userA, 'transactions', startAt, endAt);
      await repository.recordRangeCoverage(userB, 'transactions', startAt, endAt);

      // Exact match and sub-range match before bootstrap completes.
      await expect(repository.isRangeCovered(userA, 'transactions', startAt, endAt)).resolves.toBe(
        true,
      );
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, endAt - 1_000),
      ).resolves.toBe(true);
      // Uncovered earlier start and future end before bootstrapComplete is true.
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt - 1, endAt),
      ).resolves.toBe(false);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, endAt + 60_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // Complete bootstrap and establish verified per-scope pull watermark via applyCloudChanges.
      await repository.markBootstrapCompleted(userA);
      now = baseTime + 5_000;
      await repository.applyCloudChanges(userA, [], 'revision:1');

      // Strict/offline default bounds coverage to min(row.endAt, verified pull watermark).
      const futureMonthEndAt = Date.UTC(2026, 3, 1, 0, 0, 0);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 1),
      ).resolves.toBe(true);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 5_001),
      ).resolves.toBe(false);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 60_000),
      ).resolves.toBe(false);

      // Even with live sync active (allowLiveTail: true), a row downloaded only through baseTime+1
      // MUST NOT treat later ends as covered (a future-dated row already present at bootstrap may
      // not appear in incremental replay).
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 1, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(true);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 60_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, futureMonthEndAt, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // A subsequent pull advancing scopeWatermark does NOT extend coverage beyond row.endAt.
      now = baseTime + 600_000;
      await repository.applyCloudChanges(userA, [], 'revision:2');
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 600_001),
      ).resolves.toBe(false);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 605_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // Once a range with a verified future horizon (futureMonthEndAt) is downloaded, caught-up
      // live-tail covers requests up to that horizon, but never beyond it.
      now = baseTime + 5_000;
      await repository.recordRangeCoverage(userA, 'transactions', startAt, futureMonthEndAt);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 605_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(true);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, futureMonthEndAt, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(true);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, futureMonthEndAt + 1, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);
      // Offline/strict check on the future-horizon row still bounds to the verified pull watermark.
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 600_001),
      ).resolves.toBe(true);
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, futureMonthEndAt),
      ).resolves.toBe(false);
      // Earlier start still misses coverage even with live-tail active.
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt - 1, baseTime + 605_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // Strictly historical range does NOT falsely match live-tail or extended bounds.
      const janStart = Date.UTC(2026, 0, 1, 0, 0, 0);
      const janEnd = Date.UTC(2026, 1, 1, 0, 0, 0);
      await repository.recordRangeCoverage(userA, 'transactions', janStart, janEnd);
      await expect(
        repository.isRangeCovered(userA, 'transactions', janStart, janEnd - 1_000),
      ).resolves.toBe(true);
      await expect(
        repository.isRangeCovered(userA, 'transactions', janStart, janEnd + 86_400_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);
      await expect(
        repository.isRangeCovered(userA, 'transactions', janStart, baseTime + 605_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // Per-scope isolation: a historical-only group scope does NOT inherit transactions' pull watermark.
      await repository.recordGroupRangeCoverage(userA, 'grp-historical', janStart, janEnd);
      await expect(
        repository.isGroupRangeCovered(userA, 'grp-historical', janStart, baseTime + 600_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // Group wrapper parity with generic scope (bounded to its verified horizon futureMonthEndAt).
      await repository.recordGroupRangeCoverage(userA, 'grp-parity', startAt, futureMonthEndAt);
      await expect(
        repository.isRangeCovered(userA, 'group:grp-parity', startAt + 1_000, futureMonthEndAt, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(true);
      await expect(
        repository.isGroupRangeCovered(userA, 'grp-parity', startAt + 1_000, futureMonthEndAt, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(true);
      await expect(
        repository.isGroupRangeCovered(userA, 'grp-parity', startAt + 1_000, futureMonthEndAt + 1, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);
      // Offline/strict check on group wrapper rejects ranges beyond its verified watermark.
      await expect(
        repository.isGroupRangeCovered(userA, 'grp-parity', startAt + 1_000, futureMonthEndAt),
      ).resolves.toBe(false);

      // clearRangeCoverage removes only userA's coverage rows and per-scope watermarks.
      await repository.clearRangeCoverage(userA);
      await expect(repository.isRangeCovered(userA, 'transactions', startAt, endAt)).resolves.toBe(
        false,
      );
      await expect(
        repository.isGroupRangeCovered(userA, 'grp-parity', startAt, endAt),
      ).resolves.toBe(false);
      await expect(repository.isRangeCovered(userB, 'transactions', startAt, endAt)).resolves.toBe(
        true,
      );
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('does not treat mutation receipt progress or incomplete/delayed pulls as live-tail coverage', async () => {
    let now = Date.UTC(2026, 2, 15, 10, 0, 0);
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const baseTime = now;
      const startAt = baseTime - 30 * 86_400_000;
      const horizonEndAt = baseTime + 600_000;

      await repository.recordRangeCoverage(userA, 'transactions', startAt, horizonEndAt);
      await repository.markBootstrapCompleted(userA);

      // 1. Receipt-only progress via markOperationSynced advances lastSyncedAt, NOT pull watermark.
      now = baseTime + 60_000;
      await repository.commitLocalWrite(
        userA,
        'category',
        'category.archive',
        { id: 'category-1', isArchived: true },
        { categoryId: 'category-1' },
        { clientMutationId: 'coverage-receipt-only' },
      );
      await repository.markOperationSynced(
        userA,
        await outboxIdFor(userA, 'coverage-receipt-only'),
        {
          serverId: 'srv-1',
          revision: '1',
          updatedAt: now,
        },
      );
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, now + 5_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // 2. Incomplete multi-page pull (pullCompleted: false) does NOT establish verified pull coverage.
      now = baseTime + 120_000;
      await repository.applyCloudChanges(userA, [], 'revision:1', { pullCompleted: false });
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, now + 5_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);

      // 3. Completed pull establishes verified watermark -> live-tail coverage succeeds.
      now = baseTime + 180_000;
      await repository.applyCloudChanges(userA, [], 'revision:2', { pullCompleted: true });
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, now + 5_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(true);

      // 4. Delayed pull (expectedRevision ahead of lastPulledRevision) disables live-tail coverage.
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, now + 5_000, {
          allowLiveTail: true,
          expectedRevision: '3',
        }),
      ).resolves.toBe(false);

      // 5. Subsequent receipt-only progress via markSynced invalidates live-tail until next pull.
      now = baseTime + 240_000;
      const recordId = await repository.commitLocalWrite(
        userA,
        'transaction',
        'transaction.create',
        { amountMinor: 100n },
        {},
        { clientMutationId: 'coverage-record-receipt' },
      );
      await repository.markSynced(
        userA,
        await outboxIdFor(userA, 'coverage-record-receipt'),
        'transaction',
        recordId,
        { serverId: 'tx-srv-1', revision: '3', updatedAt: now },
      );
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, now + 5_000, {
          allowLiveTail: true,
        }),
      ).resolves.toBe(false);
      // Ranges strictly within the earlier verified pull watermark (baseTime + 180_000) remain covered.
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, baseTime + 180_001),
      ).resolves.toBe(true);

      // 6. Once the pull completes at revision 3, live-tail coverage resumes.
      now = baseTime + 300_000;
      await repository.applyCloudChanges(userA, [], 'revision:3', { pullCompleted: true });
      await expect(
        repository.isRangeCovered(userA, 'transactions', startAt + 1_000, now + 5_000, {
          allowLiveTail: true,
          expectedRevision: '3',
        }),
      ).resolves.toBe(true);
    } finally {
      nowSpy.mockRestore();
    }
  });
  it('upgrades a version-one database without losing user data', async () => {
    const request = indexedDB.open(WEB_DATABASE_NAME, 1);
    const oldDatabase = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onupgradeneeded = () => {
        const db = request.result;
        const records = db.createObjectStore('records', { keyPath: 'key' });
        records.createIndex('by-user-entity', ['userId', 'entityType']);
        records.createIndex('by-user-cloud', ['userId', 'entityType', 'cloudId']);
        records.put({
          key: `${userA}\u0000account\u0000account-v1`,
          userId: userA,
          entityType: 'account',
          id: 'account-v1',
          updatedAt: 3,
          record: { id: 'account-v1', name: 'Kept through upgrade' },
        });
        const outbox = db.createObjectStore('outbox', { keyPath: 'localId' });
        outbox.createIndex('by-user-created', ['userId', 'createdAt', 'localId']);
        outbox.createIndex('by-user-status', ['userId', 'status']);
        const mappings = db.createObjectStore('idMappings', { keyPath: 'key' });
        mappings.createIndex('by-user-entity-local', ['userId', 'entityType', 'localId'], {
          unique: true,
        });
        mappings.createIndex('by-user-entity-cloud', ['userId', 'entityType', 'cloudId'], {
          unique: true,
        });
        db.createObjectStore('syncState', { keyPath: 'userId' });
        const conflicts = db.createObjectStore('conflicts', { keyPath: 'conflictId' });
        conflicts.createIndex('by-user', 'userId');
        conflicts.createIndex('by-user-open', ['userId', 'resolvedAt']);
        conflicts.put({ conflictId: 'account:old-conflict', userId: userA, resolvedAt: null });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('DATABASE_SEED_FAILED'));
    });
    oldDatabase.close();

    expect(await repository.readLocal(userA, 'account')).toMatchObject([
      { id: 'account-v1', name: 'Kept through upgrade' },
    ]);
    const upgraded = await openWebDatabase();
    expect(upgraded.version).toBe(3);
    expect(Array.from(upgraded.objectStoreNames)).toContain('rangeCoverage');
    expect(
      Array.from(upgraded.transaction('conflicts').objectStore('conflicts').indexNames),
    ).toEqual(['by-user']);
  });

  it('queues group expense edits, deletes and payment undos with optimistic balances', async () => {
    const userId = 'user-expense-edit';
    const group = { _id: 'cloud-group', currency: 'USD' };
    await repository.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-dinner',
        groupId: 'cloud-group',
        accountId: 'cloud-account',
        ownerId: userId,
        title: 'Dinner',
        amountMinor: 100n,
        currency: 'USD',
        type: 'expense',
        status: 'posted',
        version: 2,
      },
    ]);
    await repository.upsertCloudPage(userId, 'expensePayer', [
      { _id: 'payer-alice', transactionId: 'cloud-dinner', userId: 'alice', amountMinor: 100n },
    ]);
    await repository.upsertCloudPage(userId, 'expenseParticipant', [
      { _id: 'part-alice', transactionId: 'cloud-dinner', userId: 'alice', amountMinor: 50n },
      { _id: 'part-bob', transactionId: 'cloud-dinner', userId: 'bob', amountMinor: 50n },
    ]);
    await repository.upsertCloudPage(userId, 'settlement', [
      {
        _id: 'cloud-payment',
        groupId: 'cloud-group',
        fromUserId: 'bob',
        toUserId: 'alice',
        amountMinor: 50n,
        currency: 'USD',
      },
    ]);
    const commit = (plan: QueuedWritePlan, clientMutationId: string) =>
      repository.commitLocalWrite(
        userId,
        plan.entityType,
        plan.operation,
        plan.record,
        plan.payload,
        {
          recordId: plan.recordId,
          clientMutationId,
          dependencies: plan.dependencies,
          relatedRecords: plan.relatedRecords,
          removedRecords: plan.removedRecords,
        },
      );
    const balances = async () =>
      projectGroupBalances(
        group,
        await repository.readLocal(userId, 'transaction'),
        await repository.readLocal(userId, 'expensePayer'),
        await repository.readLocal(userId, 'expenseParticipant'),
        await repository.readLocal(userId, 'settlement'),
      ).balances;
    expect(await balances()).toEqual({ alice: 0n, bob: 0n });

    const [transaction] = await repository.readLocal(userId, 'transaction');
    await commit(
      planExpenseUpdate({
        transaction: transaction!,
        payerRows: await repository.readLocal(userId, 'expensePayer'),
        participantRows: await repository.readLocal(userId, 'expenseParticipant'),
        title: 'Dinner',
        amountMinor: 90n,
        currency: 'USD',
        occurredAt: 1,
        participants: [
          { userId: 'alice', amountMinor: 30n, method: 'equal' },
          { userId: 'carol', amountMinor: 30n, method: 'equal' },
          { userId: 'dave', amountMinor: 30n, method: 'equal' },
        ],
        payers: [{ userId: 'alice', amountMinor: 90n }],
      }),
      'edit-dinner',
    );
    // Bob dropped off the expense but keeps his real payment, so he is owed it back.
    expect(await balances()).toEqual({ alice: 10n, bob: 50n, carol: -30n, dave: -30n });
    const participants = await repository.readLocal(userId, 'expenseParticipant');
    expect(participants.map((row) => row.userId).sort()).toEqual(['alice', 'carol', 'dave']);
    const edit = (await repository.listOutbox(userId)).find(
      (entry) => entry.operation === 'group.updateExpense',
    );
    expect(edit).toMatchObject({
      operation: 'group.updateExpense',
      recordId: 'cloud-dinner',
      dependencies: [],
      payload: { transactionId: 'cloud-dinner', accountId: 'cloud-account', expectedVersion: 2 },
    });
    expect((await repository.readLocal(userId, 'transaction'))[0]).toMatchObject({ version: 3 });

    const [edited] = await repository.readLocal(userId, 'transaction');
    await commit(planExpenseDelete(edited!, userId, 5), 'delete-dinner');
    const queuedDelete = (await repository.listOutbox(userId)).find(
      (entry) => entry.operation === 'group.deleteExpense',
    );
    expect(queuedDelete?.payload).toMatchObject({ expectedVersion: 3 });
    expect(await balances()).toEqual({ alice: -50n, bob: 50n });

    const [payment] = await repository.readLocal(userId, 'settlement');
    await commit(planSettlementRemoval(payment!, userId), 'undo-payment');
    expect(await balances()).toEqual({});
    const operations = (await repository.listOutbox(userId)).map((entry) => entry.operation);
    expect(operations.sort()).toEqual([
      'group.deleteExpense',
      'group.updateExpense',
      'settlement.remove',
    ]);
  });

  it('drops a default the server rejects for an archived record and forgets it locally', async () => {
    await repository.upsertCloudPage(userA, 'profile', [{ _id: userA, displayName: 'Owner' }]);
    const [profile] = await repository.readLocal(userA, 'profile');
    await repository.commitLocalWrite(
      userA,
      'profile',
      'user.defaultAccount',
      { ...profile, defaultAccountId: 'archived-account' },
      { accountId: 'archived-account' },
      { recordId: userA },
    );
    await repository.commitLocalWrite(
      userA,
      'profile',
      'user.defaultCategory',
      { ...(await repository.readLocal(userA, 'profile'))[0], defaultIncomeCategoryId: 'gone' },
      { transactionType: 'income', categoryId: 'gone' },
      { recordId: userA },
    );
    const results = await syncOutbox(userA, async (entry) => {
      const code =
        entry.operation === 'user.defaultAccount' ? 'INVALID_ACCOUNT' : 'INVALID_CATEGORY';
      throw new Error(`[CONVEX M(users/mutations)] Server Error Uncaught Error: ${code}`);
    });
    expect(results.map((result) => result.status)).toEqual(['dropped', 'dropped']);
    expect((await repository.listOutbox(userA)).every((entry) => entry.status === 'synced')).toBe(
      true,
    );
    expect((await repository.getLocalSyncStatus(userA)).failed).toBe(0);
    const [cleared] = await repository.readLocal(userA, 'profile');
    expect(cleared?.defaultAccountId).toBeUndefined();
    expect(cleared?.defaultIncomeCategoryId).toBeUndefined();
    expect(cleared?.displayName).toBe('Owner');
    // Nothing is queued for the profile any more, so a cloud edit applies without a conflict.
    expect(cleared?.clientUpdatedAt).toBeUndefined();
    await repository.applyCloudChanges(
      userA,
      [
        {
          entityType: 'profile',
          documentId: userA,
          revision: '9',
          updatedAt: 1,
          document: { _id: userA, displayName: 'Renamed' },
        },
      ],
      'revision:9',
    );
    expect((await repository.readLocal(userA, 'profile'))[0]?.displayName).toBe('Renamed');
    expect(await repository.readConflicts(userA)).toEqual([]);
  });

  it('matches a rejected cloud id against the local id the profile still names', async () => {
    await repository.upsertCloudPage(userA, 'profile', [{ _id: userA }]);
    await repository.upsertCloudPage(userA, 'account', [
      { _id: 'cloud-account', clientId: 'local-account' },
    ]);
    await repository.commitLocalWrite(
      userA,
      'profile',
      'user.defaultAccount',
      { ...(await repository.readLocal(userA, 'profile'))[0], defaultAccountId: 'local-account' },
      { accountId: 'cloud-account' },
      { recordId: userA },
    );
    await syncOutbox(userA, async () => {
      throw new Error('Uncaught Error: INVALID_ACCOUNT');
    });
    expect((await repository.readLocal(userA, 'profile'))[0]?.defaultAccountId).toBeUndefined();
  });

  it('keeps a newer default and other failures when a queued default is rejected', async () => {
    // Distinct creation times keep the outbox order fixed.
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1_000));
    await repository.upsertCloudPage(userA, 'profile', [{ _id: userA }]);
    await repository.commitLocalWrite(
      userA,
      'profile',
      'user.defaultAccount',
      { ...(await repository.readLocal(userA, 'profile'))[0], defaultAccountId: 'archived' },
      { accountId: 'archived' },
      { recordId: userA },
    );
    await repository.commitLocalWrite(
      userA,
      'profile',
      'user.defaultAccount',
      { ...(await repository.readLocal(userA, 'profile'))[0], defaultAccountId: 'newer' },
      { accountId: 'newer' },
      { recordId: userA },
    );
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { amount: '1.00' },
      { amount: '1.00', accountId: 'archived' },
    );
    const results = await syncOutbox(userA, async (entry) => {
      if (entry.payload.accountId === 'newer') throw new Error('Network request failed');
      throw new Error('Uncaught Error: INVALID_ACCOUNT');
    });
    // Only the matching code for a default operation is permanent.
    expect(results.map((result) => result.status)).toEqual(['dropped', 'failed', 'failed']);
    const [profile] = await repository.readLocal(userA, 'profile');
    expect(profile?.defaultAccountId).toBe('newer');
    // The newer default is still queued, so the profile keeps its local edit time.
    expect(profile?.clientUpdatedAt).toEqual(expect.any(Number));
  });

  it('keeps transient failures pending with backoff, succeeds on next eligible flush, and fails at retry cap', async () => {
    let now = 2_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { title: 'Transient coffee', amountMinor: 500n, occurredAt: now },
      { title: 'Transient coffee', amountMinor: 500n, occurredAt: now },
      { recordId: 'tx-transient', clientMutationId: 'mut-transient' },
    );
    const transientId = await outboxIdFor(userA, 'mut-transient');

    await syncOutbox(userA, async () => {
      throw new Error('503 Service Unavailable');
    });
    const afterFirst = (await repository.listOutbox(userA)).find(
      (entry) => entry.localId === transientId,
    );
    expect(afterFirst?.status).toBe('pending');
    expect(afterFirst?.retryCount).toBe(1);
    expect(afterFirst?.nextRetryAt).toBeGreaterThan(now);

    // Before nextRetryAt, flush skips the entry.
    let attempts = 0;
    await syncOutbox(userA, async () => {
      attempts += 1;
      return { serverId: 'cloud-tx-transient', revision: '1', updatedAt: now };
    });
    expect(attempts).toBe(0);

    // Once eligible, it succeeds automatically without manual retry.
    now = (afterFirst?.nextRetryAt ?? now) + 1;
    await syncOutbox(userA, async () => {
      attempts += 1;
      return { serverId: 'cloud-tx-transient', revision: '1', updatedAt: now };
    });
    expect(attempts).toBe(1);
    expect(
      (await repository.listOutbox(userA)).find((entry) => entry.localId === transientId)?.status,
    ).toBe('synced');

    // Exhausting MAX_TRANSIENT_RETRIES transitions the entry to failed.
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { title: 'Always failing', amountMinor: 900n, occurredAt: now },
      { title: 'Always failing', amountMinor: 900n, occurredAt: now },
      { recordId: 'tx-capped', clientMutationId: 'mut-capped' },
    );
    const cappedId = await outboxIdFor(userA, 'mut-capped');
    for (let attempt = 1; attempt <= MAX_TRANSIENT_RETRIES; attempt += 1) {
      await syncOutbox(userA, async () => {
        throw new Error('Network request failed');
      });
      const state = (await repository.listOutbox(userA)).find(
        (entry) => entry.localId === cappedId,
      );
      if (attempt < MAX_TRANSIENT_RETRIES) {
        expect(state?.status).toBe('pending');
        now = (state?.nextRetryAt ?? now) + 1;
      } else {
        expect(state?.status).toBe('failed');
        expect(state?.nextRetryAt).toBeUndefined();
      }
    }
  });

  it('recovers interrupted syncing entries back to pending', async () => {
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { title: 'Interrupted', amountMinor: 100n, occurredAt: 10 },
      { title: 'Interrupted', amountMinor: 100n, occurredAt: 10 },
      { recordId: 'tx-stuck', clientMutationId: 'mut-stuck' },
    );
    const stuckId = await outboxIdFor(userA, 'mut-stuck');
    await repository.updateOutboxStatus(userA, stuckId, 'syncing', 0);
    await repository.recoverInterruptedSync(userA);
    const recovered = (await repository.listOutbox(userA)).find(
      (entry) => entry.localId === stuckId,
    );
    expect(recovered?.status).toBe('pending');
    expect(recovered?.nextRetryAt).toBeUndefined();
  });

  it('materializes a conflict row on TRANSACTION_CHANGED and resolves with local or cloud', async () => {
    await repository.upsertCloudPage(userA, 'transaction', [
      {
        _id: 'cloud-tx-conflict',
        title: 'Airport taxi',
        amountMinor: 4000n,
        occurredAt: 100,
        version: 1,
        updatedAt: 100,
      },
    ]);
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.update',
      {
        _id: 'cloud-tx-conflict',
        title: 'Airport taxi',
        amountMinor: 4850n,
        occurredAt: 100,
        version: 1,
      },
      { id: 'cloud-tx-conflict', amountMinor: 4850n, expectedVersion: 1 },
      { recordId: 'cloud-tx-conflict', clientMutationId: 'mut-conflict-1' },
    );

    await syncOutbox(
      userA,
      async () => {
        throw Object.assign(new Error('TRANSACTION_CHANGED'), {
          data: { code: 'TRANSACTION_CHANGED' },
        });
      },
      {
        resolveConflictRecord: async () => ({
          _id: 'cloud-tx-conflict',
          title: 'Airport taxi',
          amountMinor: 4500n,
          occurredAt: 100,
          version: 2,
          updatedAt: 200,
        }),
      },
    );

    const status = await repository.getLocalSyncStatus(userA);
    const conflicts = await repository.readConflicts(userA);
    expect(status.conflicts).toBe(1);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      entityType: 'transaction',
      recordId: 'cloud-tx-conflict',
      localRecord: expect.objectContaining({ amountMinor: 4850n }),
      cloudRecord: expect.objectContaining({ amountMinor: 4500n, version: 2 }),
    });

    // Resolving with 'local' bumps expectedVersion and re-queues as pending.
    await repository.resolveConflict(userA, conflicts[0]!.id, 'local');
    expect(await repository.readConflicts(userA)).toEqual([]);
    const requeued = (await repository.listOutbox(userA)).find(
      (entry) => entry.clientMutationId === 'mut-conflict-1',
    );
    expect(requeued?.status).toBe('pending');
    expect(requeued?.payload.expectedVersion).toBe(2);
  });

  it('discards failed edits by restoring cloud state and discards failed creates by deleting local record', async () => {
    // 1. Failed edit restores last synced cloud state
    await repository.upsertCloudPage(userA, 'transaction', [
      {
        _id: 'cloud-tx-edit',
        title: 'Original cloud title',
        amountMinor: 2500n,
        occurredAt: 50,
        updatedAt: 50,
      },
    ]);
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.update',
      {
        _id: 'cloud-tx-edit',
        title: 'Broken local edit',
        amountMinor: 9900n,
        occurredAt: 50,
      },
      { id: 'cloud-tx-edit', title: 'Broken local edit', amountMinor: 9900n },
      { recordId: 'cloud-tx-edit', clientMutationId: 'mut-failed-edit' },
    );
    const editOutboxId = await outboxIdFor(userA, 'mut-failed-edit');
    await syncOutbox(userA, async () => {
      throw Object.assign(new Error('INVALID_ACCOUNT'), { data: { code: 'INVALID_ACCOUNT' } });
    });
    expect((await repository.getLocalSyncStatus(userA)).failed).toBe(1);

    await repository.discardFailedEntry(userA, editOutboxId);
    expect((await repository.getLocalSyncStatus(userA)).failed).toBe(0);
    expect(await repository.getLocalRecord(userA, 'transaction', 'cloud-tx-edit')).toMatchObject({
      title: 'Original cloud title',
      amountMinor: 2500n,
    });

    // 2. Failed create removes unsynced local-only record
    await repository.commitLocalWrite(
      userA,
      'transaction',
      'transaction.create',
      { title: 'Unsynced local tx', amountMinor: 1200n, occurredAt: 60 },
      { title: 'Unsynced local tx', amountMinor: 1200n, occurredAt: 60 },
      { recordId: 'local-only-tx', clientMutationId: 'mut-failed-create' },
    );
    const createOutboxId = await outboxIdFor(userA, 'mut-failed-create');
    await syncOutbox(userA, async () => {
      throw Object.assign(new Error('INVALID_AMOUNT'), { data: { code: 'INVALID_AMOUNT' } });
    });
    expect((await repository.getLocalSyncStatus(userA)).failed).toBe(1);

    await repository.discardFailedEntry(userA, createOutboxId);
    expect((await repository.getLocalSyncStatus(userA)).failed).toBe(0);
    expect(await repository.getLocalRecord(userA, 'transaction', 'local-only-tx')).toBeNull();
  });

  it('notifies only matching entity and syncStatus subscribers on single-entity local writes', async () => {
    const userId = 'user-scoped-notify';
    const reads: repository.LocalEntity[] = [];
    const entities: repository.LocalEntity[] = [
      'notification',
      'category',
      'transaction',
      'account',
      'budget',
      'goal',
      'recurringRule',
      'settings',
    ];
    let syncStatusCalls = 0;
    let wildcardCalls = 0;
    const pendingReads: Promise<unknown>[] = [];

    const unsubscribes = [
      ...entities.map((entity) =>
        repository.subscribeLocalData(userId, () => {
          reads.push(entity);
          pendingReads.push(repository.readLocal(userId, entity));
        }, [entity]),
      ),
      repository.subscribeLocalData(userId, () => {
        syncStatusCalls += 1;
      }, ['syncStatus']),
      repository.subscribeLocalData(userId, () => {
        wildcardCalls += 1;
      }),
    ];

    try {
      await repository.commitLocalWrite(
        userId,
        'notification',
        'notification.markRead',
        { id: 'notif-1', readAt: Date.now() },
        { id: 'notif-1' },
        { recordId: 'notif-1', clientMutationId: 'scoped-notif-1' },
      );
      await Promise.all(pendingReads);
      expect(reads).toEqual(['notification']);
      expect(syncStatusCalls).toBe(1);
      expect(wildcardCalls).toBe(1);

      reads.length = 0;
      pendingReads.length = 0;
      await repository.commitLocalWrite(
        userId,
        'category',
        'category.create',
        { name: 'Coffee' },
        { name: 'Coffee' },
        { clientMutationId: 'scoped-cat-1' },
      );
      await Promise.all(pendingReads);
      expect(reads).toEqual(['category']);
      expect(syncStatusCalls).toBe(2);
      expect(wildcardCalls).toBe(2);
    } finally {
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('includes relatedRecords and removedRecords scopes on commitLocalWrite and wildcard on clearLocalData', async () => {
    const userId = 'user-scoped-related-and-clear';
    const fired: repository.LocalChangeScope[] = [];
    const scopes: repository.LocalChangeScope[] = [
      'transaction',
      'expensePayer',
      'expenseParticipant',
      'account',
      'syncStatus',
    ];
    const unsubscribes = scopes.map((scope) =>
      repository.subscribeLocalData(userId, () => fired.push(scope), [scope]),
    );

    try {
      await repository.commitLocalWrite(
        userId,
        'transaction',
        'group.updateExpense',
        { id: 'txn-split-1', amountMinor: 100n },
        { transactionId: 'txn-split-1' },
        {
          recordId: 'txn-split-1',
          clientMutationId: 'scoped-split-edit',
          relatedRecords: [
            {
              entityType: 'expensePayer',
              record: { transactionId: 'txn-split-1', memberId: 'alice', amountMinor: 100n },
            },
          ],
          removedRecords: [
            {
              entityType: 'expenseParticipant',
              record: { transactionId: 'txn-split-1', memberId: 'bob', amountMinor: 50n },
            },
          ],
        },
      );
      expect(fired).toEqual(['transaction', 'expensePayer', 'expenseParticipant', 'syncStatus']);

      fired.length = 0;
      await repository.clearLocalData(userId);
      expect(fired).toEqual(scopes);
    } finally {
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('batches multi-entity cloud pages into one scoped notification and one BroadcastChannel message', async () => {
    const userId = 'user-batched-pages';
    const peer = new BroadcastChannel('finapp-web-local');
    const receivedMessages: unknown[] = [];
    peer.onmessage = (event: MessageEvent<unknown>) => {
      receivedMessages.push(event.data);
    };

    let wildcardCalls = 0;
    let transactionCalls = 0;
    let categoryCalls = 0;
    let accountCalls = 0;
    const unsubscribes = [
      repository.subscribeLocalData(userId, () => {
        wildcardCalls += 1;
      }),
      repository.subscribeLocalData(userId, () => {
        transactionCalls += 1;
      }, ['transaction']),
      repository.subscribeLocalData(userId, () => {
        categoryCalls += 1;
      }, ['category']),
      repository.subscribeLocalData(userId, () => {
        accountCalls += 1;
      }, ['account']),
    ];

    try {
      await repository.upsertCloudPages(userId, [
        {
          entityType: 'transaction',
          records: [{ _id: 'txn-1', updatedAt: 1 }],
          options: { skipLocalWrites: true },
        },
        { entityType: 'category', records: [{ _id: 'cat-1', ownerId: userId, updatedAt: 1 }] },
        { entityType: 'group', records: [{ _id: 'grp-1', updatedAt: 1 }] },
        {
          entityType: 'expensePayer',
          records: [{ _id: 'payer-1', transactionId: 'txn-1', userId: 'u1', updatedAt: 1 }],
        },
        {
          entityType: 'expenseParticipant',
          records: [{ _id: 'part-1', transactionId: 'txn-1', userId: 'u1', updatedAt: 1 }],
        },
        {
          entityType: 'transactionTag',
          records: [{ _id: 'tag-1', transactionId: 'txn-1', tag: 'food', updatedAt: 1 }],
        },
        {
          entityType: 'receiptMetadata',
          records: [{ _id: 'rec-1', transactionId: 'txn-1', updatedAt: 1 }],
        },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(wildcardCalls).toBe(1);
      expect(transactionCalls).toBe(1);
      expect(categoryCalls).toBe(1);
      expect(accountCalls).toBe(0);
      expect(receivedMessages).toHaveLength(1);
      expect(receivedMessages[0]).toEqual({
        userId,
        scopes: [
          'transaction',
          'category',
          'group',
          'expensePayer',
          'expenseParticipant',
          'transactionTag',
          'receiptMetadata',
        ],
      });
    } finally {
      peer.close();
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('delivers scoped cross-tab BroadcastChannel updates and preserves legacy string wildcards', async () => {
    const userId = 'user-cross-tab-scoped';
    const peer = new BroadcastChannel('finapp-web-local');
    const fired: repository.LocalChangeScope[] = [];
    const unsubscribes = [
      repository.subscribeLocalData(userId, () => fired.push('category'), ['category']),
      repository.subscribeLocalData(userId, () => fired.push('transaction'), ['transaction']),
      repository.subscribeLocalData(userId, () => fired.push('syncStatus'), ['syncStatus']),
    ];

    try {
      peer.postMessage({ userId, scopes: ['category'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fired).toEqual(['category']);

      fired.length = 0;
      peer.postMessage(userId);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fired).toEqual(['category', 'transaction', 'syncStatus']);
    } finally {
      peer.close();
      for (const unsubscribe of unsubscribes) unsubscribe();
    }
  });

  it('benchmarks scoped vs unscoped fan-out across 18 dashboard-like subscribers', async () => {
    const userId = 'user-web-benchmark';
    const dashboardEntities: repository.LocalEntity[] = [
      'profile',
      'settings',
      'account',
      'accountMember',
      'category',
      'transaction',
      'transactionTag',
      'group',
      'groupMember',
      'expensePayer',
      'expenseParticipant',
      'settlement',
      'budget',
      'goal',
      'goalContribution',
      'recurringRule',
      'notification',
    ];
    await repository.upsertCloudPages(
      userId,
      dashboardEntities.map((entityType) => ({
        entityType,
        records: Array.from({ length: 20 }, (_, index) => ({
          _id: `${entityType}-${index}`,
          updatedAt: index + 1,
        })),
      })),
    );

    const runScenario = async (scoped: boolean) => {
      let readCount = 0;
      let pending: Promise<unknown>[] = [];
      const unsubscribes = [
        ...dashboardEntities.map((entity) =>
          repository.subscribeLocalData(
            userId,
            () => {
              readCount += 1;
              pending.push(repository.readLocal(userId, entity));
            },
            scoped ? [entity] : ['*'],
          ),
        ),
        repository.subscribeLocalData(
          userId,
          () => {
            readCount += 1;
            pending.push(repository.getLocalSyncStatus(userId));
          },
          scoped ? ['syncStatus'] : ['*'],
        ),
      ];
      try {
        const startedAt = performance.now();
        for (let index = 0; index < 10; index += 1) {
          pending = [];
          await repository.commitLocalWrite(
            userId,
            'notification',
            'notification.markRead',
            { id: `notif-bench-${index}`, readAt: index },
            { id: `notif-bench-${index}` },
            { recordId: `notif-bench-${index}`, clientMutationId: `bench-${scoped}-${index}` },
          );
          await Promise.all(pending);
        }
        return { readCount, durationMs: performance.now() - startedAt };
      } finally {
        for (const unsubscribe of unsubscribes) unsubscribe();
      }
    };

    const unscoped = await runScenario(false);
    const scoped = await runScenario(true);

    expect(unscoped.readCount).toBe(180);
    expect(scoped.readCount).toBe(20);
    expect(scoped.durationMs).toBeLessThan(unscoped.durationMs);
  });

  it('queries active outbox statuses in (createdAt, localId) order without loading synced rows', async () => {
    const db = await openWebDatabase();
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    const seed = (
      localId: string,
      status: OutboxEntry['status'],
      createdAt: number,
      userId = userA,
    ) => {
      store.put({
        userId,
        localId,
        operation: 'transaction.create',
        payload: { localId },
        clientMutationId: `mut-${localId}`,
        createdAt,
        dependencies: [],
        retryCount: 0,
        status,
      } satisfies OutboxEntry);
    };

    seed('synced-old', 'synced', 10);
    seed('pending-b', 'pending', 200);
    seed('failed-a', 'failed', 100);
    seed('pending-a', 'pending', 200);
    seed('syncing-a', 'syncing', 150);
    seed('conflict-a', 'conflict', 50);
    seed('other-user', 'pending', 1, userB);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const active = await repository.listActiveOutbox(userA);
    expect(active.map((entry) => [entry.localId, entry.status])).toEqual([
      ['conflict-a', 'conflict'],
      ['failed-a', 'failed'],
      ['syncing-a', 'syncing'],
      ['pending-a', 'pending'],
      ['pending-b', 'pending'],
    ]);
  });

  it('uses indexed point lookups in areDependenciesMapped and payload-free counts in getLocalSyncStatus', async () => {
    const db = await openWebDatabase();
    const tx = db.transaction(['idMappings', 'outbox'], 'readwrite');
    const mappings = tx.objectStore('idMappings');
    for (let i = 0; i < 500; i += 1) {
      mappings.put({
        key: `${userA}\u0000account\u0000acc-${i}`,
        userId: userA,
        entityType: 'account',
        localId: `acc-${i}`,
        cloudId: `cloud-acc-${i}`,
      });
    }
    const outbox = tx.objectStore('outbox');
    for (let i = 0; i < 200; i += 1) {
      outbox.put({
        userId: userA,
        localId: `synced-${i}`,
        operation: 'transaction.create',
        payload: { big: 'x'.repeat(256) },
        clientMutationId: `synced-mut-${i}`,
        createdAt: i + 1,
        dependencies: [],
        retryCount: 0,
        status: 'synced',
      } satisfies OutboxEntry);
    }
    outbox.put({
      userId: userA,
      localId: 'pending-1',
      operation: 'transaction.create',
      payload: {},
      clientMutationId: 'pending-mut-1',
      createdAt: 1000,
      dependencies: [],
      retryCount: 0,
      status: 'pending',
    } satisfies OutboxEntry);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const getAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll');
    const getKeySpy = vi.spyOn(IDBIndex.prototype, 'getKey');
    const countSpy = vi.spyOn(IDBIndex.prototype, 'count');
    try {
      expect(
        await repository.areDependenciesMapped(userA, ['account:acc-10', 'account:acc-499']),
      ).toBe(true);
      expect(await repository.areDependenciesMapped(userA, ['account:acc-missing'])).toBe(false);
      expect(await repository.areDependenciesMapped(userA, ['acc-42'])).toBe(true);
      expect(getAllSpy).not.toHaveBeenCalled();
      expect(getKeySpy).toHaveBeenCalled();

      getAllSpy.mockClear();
      countSpy.mockClear();
      const status = await repository.getLocalSyncStatus(userA);
      expect(status).toMatchObject({
        pending: 1,
        syncing: 0,
        failed: 0,
        conflicts: 0,
        lastSyncedAt: null,
      });
      expect(getAllSpy).not.toHaveBeenCalled();
      expect(countSpy).toHaveBeenCalledTimes(4);
    } finally {
      getAllSpy.mockRestore();
      getKeySpy.mockRestore();
      countSpy.mockRestore();
    }
  });

  it('syncs a 25-item reverse dependency chain with 5,000 synced rows in one pass with O(batch) scans', async () => {
    const db = await openWebDatabase();
    const tx = db.transaction(['outbox', 'records'], 'readwrite');
    const outbox = tx.objectStore('outbox');
    const records = tx.objectStore('records');
    for (let i = 0; i < 5000; i += 1) {
      outbox.put({
        userId: userA,
        localId: `hist-${String(i).padStart(5, '0')}`,
        operation: 'transaction.create',
        payload: { i },
        clientMutationId: `hist-mut-${i}`,
        createdAt: i + 1,
        dependencies: [],
        retryCount: 0,
        status: 'synced',
      } satisfies OutboxEntry);
    }
    // Reverse dependency chain: item-24 (earliest) depends on item-23 ... -> item-0 (latest, no deps)
    for (let idx = 24; idx >= 0; idx -= 1) {
      const recordId = `chain-rec-${idx}`;
      const localId = `chain-outbox-${String(24 - idx).padStart(2, '0')}`;
      records.put({
        key: `${userA}\u0000account\u0000${recordId}`,
        userId: userA,
        entityType: 'account',
        id: recordId,
        updatedAt: 10000 + (24 - idx),
        record: { id: recordId, name: `Account ${idx}` },
      });
      outbox.put({
        userId: userA,
        localId,
        operation: 'account.create',
        payload: {
          name: `Account ${idx}`,
          parentId: idx > 0 ? `chain-rec-${idx - 1}` : undefined,
        },
        clientMutationId: `chain-mut-${idx}`,
        entityType: 'account',
        recordId,
        createdAt: 10000 + (24 - idx),
        dependencies: idx > 0 ? [`account:chain-rec-${idx - 1}`] : [],
        retryCount: 0,
        status: 'pending',
      } satisfies OutboxEntry);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    let syncOutboxScannedRows = 0;
    let byUserCreatedGetAllCalls = 0;
    const origIndexGetAll = IDBIndex.prototype.getAll;
    const origStoreGet = IDBObjectStore.prototype.get;
    const getAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll').mockImplementation(function (
      this: IDBIndex,
      ...args: Parameters<IDBIndex['getAll']>
    ) {
      const req = origIndexGetAll.apply(this, args);
      if (this.objectStore.name === 'outbox') {
        if (this.name === 'by-user-created') byUserCreatedGetAllCalls += 1;
        req.addEventListener('success', () => {
          const range = args[0] as IDBKeyRange | undefined;
          const lower = range?.lower as [string, string] | undefined;
          // Count initial pending scan (not markSynced rewrites) separately
          if (this.name === 'by-user-status' && lower?.[1] === 'pending') {
            if (syncOutboxScannedRows === 0) {
              syncOutboxScannedRows += (req.result as unknown[]).length;
            }
          }
        });
      }
      return req;
    });
    const getSpy = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['get']>
    ) {
      const req = origStoreGet.apply(this, args);
      if (this.name === 'outbox' && this.transaction.mode === 'readonly') {
        syncOutboxScannedRows += 1;
      }
      return req;
    });

    const sentOrder: string[] = [];
    const rewrittenParents: (string | undefined)[] = [];
    try {
      const results = await syncOutbox(userA, async (entry) => {
        sentOrder.push(entry.recordId!);
        rewrittenParents.push(entry.payload.parentId as string | undefined);
        return {
          serverId: `cloud-${entry.recordId}`,
          revision: String(sentOrder.length),
          updatedAt: 20000 + sentOrder.length,
        };
      });

      expect(results).toHaveLength(25);
      expect(results.every((item) => item.status === 'synced')).toBe(true);
      expect(sentOrder).toEqual(Array.from({ length: 25 }, (_, i) => `chain-rec-${i}`));
      expect(rewrittenParents[0]).toBeUndefined();
      expect(rewrittenParents[1]).toBe('cloud-chain-rec-0');
      expect(rewrittenParents[24]).toBe('cloud-chain-rec-23');
      expect(byUserCreatedGetAllCalls).toBe(0);
      expect(syncOutboxScannedRows).toBeLessThan(100);
    } finally {
      getAllSpy.mockRestore();
      getSpy.mockRestore();
    }
  });

  it('prunes synced outbox rows older than retention window and enforces maxRetained without touching active rows', async () => {
    const db = await openWebDatabase();
    const tx = db.transaction('outbox', 'readwrite');
    const store = tx.objectStore('outbox');
    const now = 10_000_000;
    // 15 old synced rows (older than 5 min)
    for (let i = 0; i < 15; i += 1) {
      store.put({
        userId: userA,
        localId: `old-synced-${i}`,
        operation: 'transaction.create',
        payload: {},
        clientMutationId: `old-mut-${i}`,
        createdAt: now - 10 * 60 * 1000 + i,
        dependencies: [],
        retryCount: 0,
        status: 'synced',
      } satisfies OutboxEntry);
    }
    // 12 recent synced rows (within 5 min)
    for (let i = 0; i < 12; i += 1) {
      store.put({
        userId: userA,
        localId: `recent-synced-${String(i).padStart(2, '0')}`,
        operation: 'transaction.create',
        payload: {},
        clientMutationId: `recent-mut-${i}`,
        createdAt: now - 60 * 1000 + i,
        dependencies: [],
        retryCount: 0,
        status: 'synced',
      } satisfies OutboxEntry);
    }
    // Active rows that must never be pruned
    store.put({
      userId: userA,
      localId: 'old-pending',
      operation: 'transaction.create',
      payload: {},
      clientMutationId: 'old-pending-mut',
      createdAt: now - 20 * 60 * 1000,
      dependencies: [],
      retryCount: 0,
      status: 'pending',
    } satisfies OutboxEntry);
    // Other user's old synced row must never be pruned
    store.put({
      userId: userB,
      localId: 'userb-old-synced',
      operation: 'transaction.create',
      payload: {},
      clientMutationId: 'userb-old-mut',
      createdAt: now - 20 * 60 * 1000,
      dependencies: [],
      retryCount: 0,
      status: 'synced',
    } satisfies OutboxEntry);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const deleted = await repository.pruneSyncedOutbox(userA, {
      olderThanMs: 5 * 60 * 1000,
      maxRetained: 5,
      now,
    });
    expect(deleted).toBe(22); // 15 old + 7 excess recent

    const remainingA = await repository.listOutbox(userA);
    expect(remainingA.filter((e) => e.status === 'pending').map((e) => e.localId)).toEqual([
      'old-pending',
    ]);
    expect(remainingA.filter((e) => e.status === 'synced').map((e) => e.localId)).toEqual([
      'recent-synced-07',
      'recent-synced-08',
      'recent-synced-09',
      'recent-synced-10',
      'recent-synced-11',
    ]);
    expect((await repository.listOutbox(userB)).map((e) => e.localId)).toEqual([
      'userb-old-synced',
    ]);
  });

  it('derives LocalSyncStatus from outbox entries without duplicating outbox scans', async () => {
    const userId = 'user-status-summary';
    await repository.commitLocalWrite(
      userId,
      'account',
      'account.create',
      { name: 'A' },
      { id: 'acc-a', name: 'A' },
      { recordId: 'acc-a', clientMutationId: 'm-1' },
    );
    await repository.commitLocalWrite(
      userId,
      'account',
      'account.create',
      { name: 'B' },
      { id: 'acc-b', name: 'B' },
      { recordId: 'acc-b', clientMutationId: 'm-2' },
    );
    await repository.commitLocalWrite(
      userId,
      'account',
      'account.create',
      { name: 'C' },
      { id: 'acc-c', name: 'C' },
      { recordId: 'acc-c', clientMutationId: 'm-3' },
    );
    const entries = await repository.listOutbox(userId);
    await repository.updateOutboxStatus(userId, entries[0]!.localId, 'syncing', 0);
    await repository.updateOutboxStatus(userId, entries[1]!.localId, 'failed', 1, null, 'BOOM');

    const latestEntries = await repository.listOutbox(userId);
    const syncState = await repository.getSyncState(userId);
    const derived = repository.summarizeLocalSyncStatus(
      latestEntries,
      syncState.lastSyncedAt,
      syncState.accountBalancesPending,
    );
    const fromRepo = await repository.getLocalSyncStatus(userId);

    expect(derived).toEqual(fromRepo);
    expect(derived).toEqual({
      pending: 1,
      syncing: 1,
      failed: 1,
      conflicts: 0,
      lastSyncedAt: null,
      accountBalancesPending: true,
    });
  });

  it('emits syncStatus from recoverInterruptedSync only when syncing rows transition to pending', async () => {
    const userId = 'user-recover-guard';
    let notifications = 0;
    const unsubscribe = repository.subscribeLocalData(userId, () => {
      notifications += 1;
    }, ['syncStatus']);
    try {
      await repository.recoverInterruptedSync(userId);
      expect(notifications).toBe(0);

      await repository.commitLocalWrite(
        userId,
        'account',
        'account.create',
        { name: 'Pending' },
        { id: 'acc-recover-pending', name: 'Pending' },
        { recordId: 'acc-recover-pending', clientMutationId: 'recover-pending-1' },
      );
      notifications = 0;
      await repository.recoverInterruptedSync(userId);
      expect(notifications).toBe(0);

      const [entry] = await repository.listOutbox(userId);
      await repository.updateOutboxStatus(userId, entry!.localId, 'syncing', 0);
      notifications = 0;

      await repository.recoverInterruptedSync(userId);
      expect(notifications).toBe(1);
      expect((await repository.listOutbox(userId))[0]?.status).toBe('pending');
    } finally {
      unsubscribe();
    }
  });

  it('records a conflict and preserves local snapshot on newer cloud edits while ignoring identical echoes', async () => {
    const userId = 'user-newer-cloud-conflict';
    const localId = await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.create',
      { id: 'txn-newer-cloud', title: 'Lunch', amountMinor: 1500n, occurredAt: 100 },
      { title: 'Lunch', amountMinor: 1500n },
      { clientMutationId: 'newer-cloud-create' },
    );
    await repository.markSynced(
      userId,
      await outboxIdFor(userId, 'newer-cloud-create'),
      'transaction',
      localId,
      { serverId: 'cloud-txn-newer', revision: '1', updatedAt: 100 },
    );

    await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.update',
      { id: localId, title: 'Lunch with team', amountMinor: 2200n, occurredAt: 100 },
      { id: 'cloud-txn-newer', title: 'Lunch with team', amountMinor: 2200n },
      { recordId: localId, clientMutationId: 'newer-cloud-edit' },
    );

    // Identical cloud echo (even with newer updatedAt) must not create a false conflict.
    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-txn-newer',
          revision: 2n,
          updatedAt: Date.now() + 60_000,
          document: {
            clientId: localId,
            title: 'Lunch with team',
            amountMinor: 2200n,
            occurredAt: 100,
          },
        },
      ],
      'cursor-echo',
    );
    expect(await repository.readConflicts(userId)).toEqual([]);

    // Make a new local edit, then receive a DIFFERENT newer cloud edit via applyCloudChanges.
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.update',
      { id: localId, title: 'Offline web edit', amountMinor: 2450n, occurredAt: 100 },
      { id: 'cloud-txn-newer', title: 'Offline web edit', amountMinor: 2450n },
      { recordId: localId, clientMutationId: 'newer-cloud-edit-2' },
    );
    const newerTimestamp = Date.now() + 120_000;
    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-txn-newer',
          revision: 3n,
          updatedAt: newerTimestamp,
          document: {
            clientId: localId,
            title: 'Newer mobile edit',
            amountMinor: 3100n,
            occurredAt: 100,
          },
        },
      ],
      'cursor-newer',
    );

    expect(await repository.getLocalRecord(userId, 'transaction', localId)).toMatchObject({
      title: 'Offline web edit',
      amountMinor: 2450n,
    });
    const conflicts = await repository.readConflicts(userId);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      entityType: 'transaction',
      recordId: localId,
      localRecord: expect.objectContaining({ title: 'Offline web edit', amountMinor: 2450n }),
      cloudRecord: expect.objectContaining({ title: 'Newer mobile edit', amountMinor: 3100n }),
    });
    const activeEntries = (await repository.listOutbox(userId)).filter(
      (entry) => entry.clientMutationId !== 'newer-cloud-create',
    );
    expect(activeEntries.every((entry) => entry.status === 'conflict')).toBe(true);
    expect(
      (await repository.listOutbox(userId)).find(
        (entry) => entry.clientMutationId === 'newer-cloud-create',
      )?.status,
    ).toBe('synced');

    // upsertCloudPage with a newer differing record on a dirty non-account entity also conflicts.
    await repository.upsertCloudPage(userId, 'category', [
      { _id: 'cat-newer', name: 'Food', updatedAt: 10 },
    ]);
    await repository.commitLocalWrite(
      userId,
      'category',
      'category.update',
      { id: 'cat-newer', _id: 'cat-newer', name: 'Dining Local' },
      { id: 'cat-newer', name: 'Dining Local' },
      { recordId: 'cat-newer', clientMutationId: 'cat-local-edit' },
    );
    expect(
      await repository.upsertCloudPage(userId, 'category', [
        { _id: 'cat-newer', name: 'Dining Cloud', updatedAt: Date.now() + 60_000 },
      ]),
    ).toBe(false);
    expect(await repository.getLocalRecord(userId, 'category', 'cat-newer')).toMatchObject({
      name: 'Dining Local',
    });
    expect(
      (await repository.readConflicts(userId)).some(
        (conflict) => conflict.recordId === 'cat-newer',
      ),
    ).toBe(true);
  });

  it('preserves local snapshot so group expense TRANSACTION_CHANGED displays a non-blank local vs cloud diff', async () => {
    const userId = 'user-group-expense-diff';
    await repository.upsertCloudPage(userId, 'transaction', [
      {
        _id: 'cloud-group-tx',
        groupId: 'cloud-group-1',
        title: 'Dinner',
        amountMinor: 6000n,
        occurredAt: 100,
        version: 1,
        updatedAt: 100,
      },
    ]);
    await repository.commitLocalWrite(
      userId,
      'transaction',
      'group.updateExpense',
      {
        id: 'cloud-group-tx',
        _id: 'cloud-group-tx',
        groupId: 'cloud-group-1',
        title: 'Dinner (Web draft)',
        amountMinor: 6800n,
        occurredAt: 100,
        version: 1,
      },
      {
        transactionId: 'cloud-group-tx',
        title: 'Dinner (Web draft)',
        amountMinor: 6800n,
        expectedVersion: 1,
      },
      { recordId: 'cloud-group-tx', clientMutationId: 'mut-group-diff' },
    );

    // Newer cloud update arrives via applyCloudChanges before syncOutbox runs.
    await repository.applyCloudChanges(
      userId,
      [
        {
          entityType: 'transaction',
          documentId: 'cloud-group-tx',
          revision: 12n,
          updatedAt: Date.now() + 60_000,
          document: {
            groupId: 'cloud-group-1',
            title: 'Dinner (Mobile edit)',
            amountMinor: 7200n,
            occurredAt: 100,
            version: 2,
          },
        },
      ],
      'cursor-group-diff',
    );

    // Even if recordOutboxConflict runs for TRANSACTION_CHANGED, local snapshot is preserved.
    const entry = (await repository.listOutbox(userId)).find(
      (item) => item.clientMutationId === 'mut-group-diff',
    )!;
    const localSnapshot = await repository.getLocalRecord(userId, 'transaction', 'cloud-group-tx');
    await repository.recordOutboxConflict(userId, entry, {
      localRecord: localSnapshot,
      cloudRecord: {
        _id: 'cloud-group-tx',
        groupId: 'cloud-group-1',
        title: 'Dinner (Mobile edit)',
        amountMinor: 7200n,
        occurredAt: 100,
        version: 2,
        updatedAt: Date.now() + 60_000,
      },
      retryCount: 1,
      lastError: 'This shared expense changed on another device.',
    });

    const [conflict] = await repository.readConflicts(userId);
    expect(conflict).toBeDefined();
    expect(conflict!.localRecord.title).toBe('Dinner (Web draft)');
    expect(conflict!.localRecord.amountMinor).toBe(6800n);
    expect(conflict!.cloudRecord.title).toBe('Dinner (Mobile edit)');
    expect(conflict!.cloudRecord.amountMinor).toBe(7200n);
    expect(conflict!.localRecord.title).not.toBe(conflict!.cloudRecord.title);
    expect(conflict!.localRecord.amountMinor).not.toBe(conflict!.cloudRecord.amountMinor);
  });

  it('cascades discardFailedEntry across multi-level dependent child outbox rows and cleans up unmapped child records', async () => {
    const userId = 'user-cascade-discard';
    const parentAccountId = await repository.commitLocalWrite(
      userId,
      'account',
      'account.create',
      { name: 'Offline Account', balanceMinor: 0n },
      { name: 'Offline Account' },
      { clientMutationId: 'mut-parent-account' },
    );
    const childTxnId = await repository.commitLocalWrite(
      userId,
      'transaction',
      'transaction.create',
      { title: 'Child Expense', accountId: parentAccountId, amountMinor: 500n, occurredAt: 100 },
      { title: 'Child Expense', accountId: parentAccountId, amountMinor: 500n },
      { clientMutationId: 'mut-child-txn', dependencies: [`account:${parentAccountId}`] },
    );
    const grandchildTagId = await repository.commitLocalWrite(
      userId,
      'transactionTag',
      'transactionTag.create',
      { transactionId: childTxnId, tag: 'travel' },
      { transactionId: childTxnId, tag: 'travel' },
      { clientMutationId: 'mut-grandchild-tag', dependencies: [childTxnId] },
    );
    // Unrelated pending record must remain untouched.
    const unrelatedId = await repository.commitLocalWrite(
      userId,
      'category',
      'category.create',
      { name: 'Unrelated Category' },
      { name: 'Unrelated Category' },
      { clientMutationId: 'mut-unrelated-cat' },
    );

    const parentOutboxId = await outboxIdFor(userId, 'mut-parent-account');
    await repository.updateOutboxStatus(userId, parentOutboxId, 'failed', 1, null, 'REJECTED');

    await repository.discardFailedEntry(userId, parentOutboxId);

    const remainingOutbox = await repository.listOutbox(userId);
    expect(remainingOutbox.map((entry) => entry.clientMutationId)).toEqual(['mut-unrelated-cat']);
    expect(await repository.getLocalRecord(userId, 'account', parentAccountId)).toBeNull();
    expect(await repository.getLocalRecord(userId, 'transaction', childTxnId)).toBeNull();
    expect(await repository.getLocalRecord(userId, 'transactionTag', grandchildTagId)).toBeNull();
    expect(await repository.getLocalRecord(userId, 'category', unrelatedId)).toMatchObject({
      name: 'Unrelated Category',
    });
  });

  it('syncOutbox syncs ready entries after 30 backed-off or dependency-blocked entries in one pass while preserving per-record FIFO', async () => {
    const userId = 'user-ready-first-web';
    let now = 5_000_000;
    const futureRetryAt = now + 60_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      // 15 backed-off entries on distinct records
      const backedOffRecordId = await repository.commitLocalWrite(
        userId,
        'transaction',
        'transaction.create',
        { title: 'Backed off 0', amountMinor: 100n, occurredAt: 10 },
        { title: 'Backed off 0' },
        { clientMutationId: 'backed-off-0' },
      );
      await repository.updateOutboxStatus(
        userId,
        await outboxIdFor(userId, 'backed-off-0'),
        'pending',
        1,
        futureRetryAt,
        'temporary',
      );
      now += 10;
      // A second ready edit on the SAME backed-off record must NOT overtake it!
      await repository.commitLocalWrite(
        userId,
        'transaction',
        'transaction.update',
        { id: backedOffRecordId, title: 'Second edit on backed-off', amountMinor: 150n },
        { id: backedOffRecordId, title: 'Second edit on backed-off' },
        { recordId: backedOffRecordId, clientMutationId: 'fifo-follower' },
      );

      for (let index = 1; index < 15; index += 1) {
        now += 10;
        await repository.commitLocalWrite(
          userId,
          'transaction',
          'transaction.create',
          { title: `Backed off ${index}`, amountMinor: 100n, occurredAt: 10 + index },
          { title: `Backed off ${index}` },
          { clientMutationId: `backed-off-${index}` },
        );
        await repository.updateOutboxStatus(
          userId,
          await outboxIdFor(userId, `backed-off-${index}`),
          'pending',
          1,
          futureRetryAt,
          'temporary',
        );
      }

      // 15 dependency-blocked entries referencing an unmapped parent
      for (let index = 0; index < 15; index += 1) {
        now += 10;
        await repository.commitLocalWrite(
          userId,
          'transaction',
          'transaction.create',
          { title: `Dep blocked ${index}`, amountMinor: 200n, occurredAt: 100 + index },
          { title: `Dep blocked ${index}` },
          {
            clientMutationId: `dep-blocked-${index}`,
            dependencies: ['account:missing-parent-account'],
          },
        );
      }

      // Ready entries queued after the 30 blocked entries (including a parent + dependent child)
      now += 10;
      const readyParentId = await repository.commitLocalWrite(
        userId,
        'account',
        'account.create',
        { name: 'Ready Parent Account' },
        { name: 'Ready Parent Account' },
        { clientMutationId: 'ready-parent' },
      );
      now += 10;
      await repository.commitLocalWrite(
        userId,
        'transaction',
        'transaction.create',
        {
          title: 'Ready Child Expense',
          accountId: readyParentId,
          amountMinor: 900n,
          occurredAt: 200,
        },
        { title: 'Ready Child Expense', accountId: readyParentId, amountMinor: 900n },
        { clientMutationId: 'ready-child', dependencies: [`account:${readyParentId}`] },
      );

      const sentMutations: string[] = [];
      let rev = 1;
      const results = await syncOutbox(userId, async (entry) => {
        sentMutations.push(entry.clientMutationId);
        rev += 1;
        return { serverId: `srv-${entry.clientMutationId}`, revision: String(rev), updatedAt: 500 };
      });

      expect(sentMutations).toEqual(['ready-parent', 'ready-child']);
      expect(results).toHaveLength(2);
      expect(results.every((result) => result.status === 'synced')).toBe(true);
      // Verify per-record FIFO follower did NOT run ahead of its backed-off first edit
      expect(
        (await repository.listOutbox(userId)).find(
          (entry) => entry.clientMutationId === 'fifo-follower',
        )?.status,
      ).toBe('pending');
    } finally {
      vi.restoreAllMocks();
    }
  });
});
