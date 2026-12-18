import { afterEach, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import {
  bootstrapSection,
  bootstrapTransactions,
  groupTransactionRange,
  transactionRange,
} from '../../convex/sync/queries';
import schema from '../../convex/schema';

const modules = import.meta.glob('../../convex/**/*.ts');
afterEach(() => vi.useRealTimers());

async function makeAuthenticatedUser() {
  const t = convexTest(schema, modules);
  const identity = { subject: 'sync-contract-user', email: 'sync@example.com', name: 'Sync User' };
  const userId = await t.run((ctx) =>
    ctx.db.insert('users', {
      emailVerificationTime: 1,
      identityId: identity.subject,
      email: identity.email,
      displayName: identity.name,
    }),
  );
  return { t, userId, authenticated: t.withIdentity(identity) };
}

describe('authenticated local-first sync contract', () => {
  it('rejects unauthenticated bootstrap and oversized pages', async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.sync.queries.bootstrapIdentity, {})).rejects.toThrow('AUTH_REQUIRED');

    const { authenticated } = await makeAuthenticatedUser();
    await expect(
      authenticated.query(api.sync.queries.bootstrapSection, {
        section: 'accounts',
        paginationOpts: { numItems: 101, cursor: null },
      }),
    ).rejects.toThrow('INVALID_PAGE_SIZE');
  });

  it('returns transaction ranges with inclusive start and exclusive end', async () => {
    const { authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const common = {
      accountId,
      type: 'expense' as const,
      amountMinor: 100n,
      currency: 'INR',
      title: 'Range item',
    };
    await authenticated.mutation(api.transactions.mutations.create, {
      ...common,
      occurredAt: 1_000,
      clientMutationId: 'sync-range-start',
    });
    await authenticated.mutation(api.transactions.mutations.create, {
      ...common,
      occurredAt: 2_000,
      clientMutationId: 'sync-range-end',
    });

    const page = await authenticated.query(api.sync.queries.transactionRange, {
      startAt: 1_000,
      endAt: 2_000,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.page).toHaveLength(1);
    expect(page.page[0]?.occurredAt).toBe(1_000);
    expect(page.related.accounts).toHaveLength(1);
    await expect(
      authenticated.query(api.sync.queries.transactionRange, {
        startAt: 2_000,
        endAt: 1_000,
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
  });

  it('soft-deletes only owned personal transactions and replays the deletion idempotently', async () => {
    const { t, authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Deletion test account',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const transactionId = await authenticated.mutation(api.transactions.mutations.create, {
      accountId,
      type: 'expense',
      amountMinor: 100n,
      currency: 'INR',
      title: 'Delete me',
      occurredAt: 1_000,
      clientMutationId: 'sync-delete-personal',
    });
    const deleteArgs = {
      transactionId,
      clientMutationId: 'sync-delete-once',
    };

    expect(await authenticated.mutation(api.transactions.mutations.softDelete, deleteArgs)).toBe(
      transactionId,
    );
    expect(await authenticated.mutation(api.transactions.mutations.softDelete, deleteArgs)).toBe(
      transactionId,
    );
    expect(await t.run((ctx) => ctx.db.get(transactionId))).toMatchObject({
      deletedAt: expect.any(Number),
    });

    const otherIdentity = {
      subject: 'sync-contract-other-user',
      email: 'sync-other@example.com',
    };
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: otherIdentity.subject,
        email: otherIdentity.email,
        displayName: 'Other User',
      }),
    );
    const other = t.withIdentity(otherIdentity);
    await expect(
      other.mutation(api.transactions.mutations.softDelete, {
        transactionId,
        clientMutationId: 'sync-delete-not-owner',
      }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');

    const groupTransactionId = await authenticated.mutation(api.transactions.mutations.create, {
      accountId,
      type: 'expense',
      amountMinor: 100n,
      currency: 'INR',
      title: 'Shared transaction',
      occurredAt: 2_000,
      clientMutationId: 'sync-delete-group-create',
    });
    await t.run((ctx) => ctx.db.patch(groupTransactionId, { groupId: 'shared-group' }));
    await expect(
      authenticated.mutation(api.transactions.mutations.softDelete, {
        transactionId: groupTransactionId,
        clientMutationId: 'sync-delete-group',
      }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');
  });

  it('persists client UUIDs and rejects a collision while replaying idempotently', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const clientId = '82d3a038-b0d0-4fb7-84c9-8207143ca190';
    const input = {
      name: 'Replay-safe wallet',
      type: 'wallet' as const,
      currency: 'INR',
      openingBalanceMinor: 500n,
      isIncludedInTotal: true,
      clientMutationId: 'account-create-once',
      clientId,
    };
    const firstId = await authenticated.mutation(api.accounts.mutations.create, input);
    const replayedId = await authenticated.mutation(api.accounts.mutations.create, input);
    expect(replayedId).toBe(firstId);
    expect(await t.run((ctx) => ctx.db.query('accounts').collect())).toMatchObject([
      { clientId, _id: firstId },
    ]);
    await expect(
      authenticated.mutation(api.accounts.mutations.create, {
        ...input,
        clientMutationId: 'account-create-collision',
        name: 'Collision',
      }),
    ).rejects.toThrow('CLIENT_ID_COLLISION');
    expect(await t.run((ctx) => ctx.db.query('accounts').collect())).toHaveLength(1);
    const page = await authenticated.query(api.sync.queries.changes, {
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(page.page).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeUserId: userId,
          entityType: 'accounts',
          documentId: firstId,
          revision: 1n,
        }),
      ]),
    );
    expect(page.latestRevision).toBe(1n);
  });

  it('resumes changes by revision so later edits are pulled after a finished page', async () => {
    const { authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Test',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const caughtUp = await authenticated.query(api.sync.queries.changes, {
      paginationOpts: { numItems: 100, cursor: null },
    });
    expect(caughtUp.isDone).toBe(true);
    const pulledThrough = caughtUp.page.at(-1)!.revision;

    // Archived somewhere else (web, MCP) after this device caught up.
    await authenticated.mutation(api.accounts.mutations.archive, { accountId });

    // The finished page's cursor points past the end, so it can never see that archive...
    const stale = await authenticated.query(api.sync.queries.changes, {
      paginationOpts: { numItems: 100, cursor: caughtUp.continueCursor },
    });
    expect(stale.page).toEqual([]);
    // ...while resuming from the last applied revision does.
    const resumed = await authenticated.query(api.sync.queries.changes, {
      afterRevision: pulledThrough,
      paginationOpts: { numItems: 100, cursor: null },
    });
    expect(resumed.page.every((change) => change.revision > pulledThrough)).toBe(true);
    expect(resumed.page).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: 'accounts',
          documentId: accountId,
          document: expect.objectContaining({ archivedAt: expect.any(Number) }),
        }),
      ]),
    );
    expect(resumed.latestRevision).toBe(resumed.page.at(-1)!.revision);
  });

  it('persists, validates, and clears account colors', async () => {
    const { authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Color test account',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const setColor = {
      accountId,
      color: '#B7FF4A',
      clientMutationId: 'account-color-set',
    };
    await authenticated.mutation(api.accounts.mutations.setColor, setColor);
    await authenticated.mutation(api.accounts.mutations.setColor, setColor);
    const colored = await authenticated.query(api.accounts.queries.detail, { accountId });
    expect(colored?.account.color).toBe('#B7FF4A');

    await expect(
      authenticated.mutation(api.accounts.mutations.setColor, {
        accountId,
        color: 'lime',
        clientMutationId: 'account-color-invalid',
      }),
    ).rejects.toThrow('INVALID_ACCOUNT');
    const unchanged = await authenticated.query(api.accounts.queries.detail, { accountId });
    expect(unchanged?.account.color).toBe('#B7FF4A');

    await authenticated.mutation(api.accounts.mutations.setColor, {
      accountId,
      color: null,
      clientMutationId: 'account-color-clear',
    });
    const cleared = await authenticated.query(api.accounts.queries.detail, { accountId });
    expect(cleared?.account.color).toBeUndefined();
  });

  it('updates account details atomically with ownership, replay, and field invariants', async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'sync-contract-user',
        email: 'sync@example.com',
        displayName: 'Sync User',
      }),
    );
    const authenticated = t.withIdentity({
      subject: 'sync-contract-user',
      email: 'sync@example.com',
    });
    const other = t.withIdentity({ subject: 'other-owner', email: 'other@example.com' });
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Before',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 1250n,
      isIncludedInTotal: true,
      clientMutationId: 'account-details-create',
    });
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'other-owner',
        email: 'other@example.com',
        displayName: 'Other',
      }),
    );
    const input = {
      accountId,
      name: '  Emergency reserve  ',
      type: 'other' as const,
      customType: ' Savings ',
      currency: 'USD',
      openingBalanceMinor: 98_765n,
      icon: 'Landmark',
      color: '#B7FF4A',
      isIncludedInTotal: false,
      clientMutationId: 'account-details-update',
    };
    await expect(other.mutation(api.accounts.mutations.updateDetails, input)).rejects.toThrow(
      'ACCOUNT_UNAVAILABLE',
    );
    const updatedId = await authenticated.mutation(api.accounts.mutations.updateDetails, input);
    expect(await authenticated.mutation(api.accounts.mutations.updateDetails, input)).toBe(
      updatedId,
    );
    const detail = await authenticated.query(api.accounts.queries.detail, { accountId });
    expect(detail?.account).toMatchObject({
      name: 'Emergency reserve',
      type: 'other',
      customType: 'Savings',
      currency: 'USD',
      openingBalanceMinor: 98_765n,
      icon: 'Landmark',
      color: '#B7FF4A',
      isIncludedInTotal: false,
    });
    const changes = await authenticated.query(api.sync.queries.changes, {
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(changes.page.filter((change) => change.entityType === 'accounts')).toHaveLength(2);
    for (const [patch, clientMutationId] of [
      [{ name: '   ' }, 'account-details-blank'],
      [{ name: 'a'.repeat(81) }, 'account-details-long-name'],
      [{ openingBalanceMinor: -1n }, 'account-details-negative-balance'],
      [{ customType: ' '.repeat(41) }, 'account-details-long-type'],
      [{ icon: 'x'.repeat(81) }, 'account-details-long-icon'],
      [{ color: 'lime' }, 'account-details-invalid-color'],
      [{ currency: 'ZZZ' }, 'account-details-invalid-currency'],
    ] as const) {
      await expect(
        authenticated.mutation(api.accounts.mutations.updateDetails, {
          ...input,
          ...patch,
          clientMutationId,
        }),
      ).rejects.toThrow();
    }
    expect(
      (await authenticated.query(api.accounts.queries.detail, { accountId }))?.account,
    ).toMatchObject({
      name: 'Emergency reserve',
      openingBalanceMinor: 98_765n,
      currency: 'USD',
    });
  });

  it('prevents currency changes on accounts referenced by transactions but permits other edits', async () => {
    const { authenticated } = await makeAuthenticatedUser();
    const createAccount = async (name: string) =>
      authenticated.mutation(api.accounts.mutations.create, {
        name,
        type: 'bank' as const,
        currency: 'INR',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
      });
    const sourceAccountId = await createAccount('Source');
    const destinationAccountId = await createAccount('Destination');
    const unusedAccountId = await createAccount('Unused');
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: sourceAccountId,
      transferAccountId: destinationAccountId,
      type: 'transfer',
      amountMinor: 1500n,
      currency: 'INR',
      title: 'Move funds',
      occurredAt: 1_000,
      clientMutationId: 'account-currency-transfer',
    });
    const update = (
      accountId: typeof sourceAccountId,
      currency: string,
      name: string,
      clientMutationId: string,
    ) =>
      authenticated.mutation(api.accounts.mutations.updateDetails, {
        accountId,
        name,
        type: 'bank',
        currency,
        openingBalanceMinor: 0n,
        icon: null,
        color: '#B7FF4A',
        isIncludedInTotal: true,
        clientMutationId,
      });

    await expect(
      update(sourceAccountId, 'USD', 'Source', 'source-currency-change'),
    ).rejects.toThrow('ACCOUNT_CURRENCY_IN_USE');
    await expect(
      update(destinationAccountId, 'USD', 'Destination', 'destination-currency-change'),
    ).rejects.toThrow('ACCOUNT_CURRENCY_IN_USE');
    await expect(update(sourceAccountId, 'INR', 'Renamed source', 'source-rename')).resolves.toBe(
      sourceAccountId,
    );
    await expect(update(unusedAccountId, 'USD', 'Unused', 'unused-currency-change')).resolves.toBe(
      unusedAccountId,
    );
  });
  it('paginates group transactions and settlements through separate queries', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const groupId = await authenticated.mutation(api.groups.mutations.create, {
      name: 'Range group',
      currency: 'INR',
      memberUsernames: [],
      clientMutationId: 'group-range-create',
    });
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Range account',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const { splitTransactionId, otherUserId } = await t.run(async (ctx) => {
      const other = await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'sync-range-participant',
        email: 'range-participant@example.com',
        displayName: 'Range Participant',
      });
      let firstTransactionId;
      for (const occurredAt of [1_000, 2_000]) {
        const transactionId = await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId,
          type: 'expense',
          amountMinor: 100n,
          currency: 'INR',
          groupId: String(groupId),
          title: `Group transaction ${occurredAt}`,
          occurredAt,
          status: 'posted',
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
        if (occurredAt === 1_000) {
          firstTransactionId = transactionId;
          await ctx.db.insert('expensePayers', {
            transactionId,
            userId,
            amountMinor: 100n,
          });
          await ctx.db.insert('expenseParticipants', {
            transactionId,
            userId,
            amountMinor: 50n,
            method: 'equal',
          });
          await ctx.db.insert('expenseParticipants', {
            transactionId,
            userId: other,
            amountMinor: 50n,
            method: 'equal',
          });
        }
        await ctx.db.insert('settlements', {
          groupId,
          fromUserId: userId,
          toUserId: userId,
          amountMinor: 100n,
          currency: 'INR',
          accountId,
          occurredAt,
          createdAt: occurredAt,
        });
      }
      return { splitTransactionId: firstTransactionId!, otherUserId: other };
    });

    const firstTransactions = await authenticated.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: 0,
      endAt: 3_000,
      paginationOpts: { numItems: 1, cursor: null },
    });
    const firstSettlements = await authenticated.query(api.sync.queries.groupSettlementRange, {
      groupId,
      startAt: 0,
      endAt: 3_000,
      paginationOpts: { numItems: 1, cursor: null },
    });
    expect(firstTransactions.transactions.page).toHaveLength(1);
    expect(firstTransactions.transactions.isDone).toBe(false);
    expect('payersAndParticipants' in firstTransactions).toBe(false);
    expect(firstTransactions.related.payers).toEqual([
      expect.objectContaining({
        transactionId: splitTransactionId,
        userId,
        amountMinor: 100n,
      }),
    ]);
    expect(firstTransactions.related.participants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: splitTransactionId,
          userId,
          amountMinor: 50n,
          method: 'equal',
        }),
        expect.objectContaining({
          transactionId: splitTransactionId,
          userId: otherUserId,
          amountMinor: 50n,
          method: 'equal',
        }),
      ]),
    );
    expect(firstTransactions.related.people).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ _id: userId }),
        expect.objectContaining({ _id: otherUserId, displayName: 'Range Participant' }),
      ]),
    );
    expect(firstSettlements.settlements.page).toHaveLength(1);
    expect(firstSettlements.settlements.isDone).toBe(false);

    const secondTransactions = await authenticated.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: 0,
      endAt: 3_000,
      paginationOpts: { numItems: 1, cursor: firstTransactions.transactions.continueCursor },
    });
    const secondSettlements = await authenticated.query(api.sync.queries.groupSettlementRange, {
      groupId,
      startAt: 0,
      endAt: 3_000,
      paginationOpts: { numItems: 1, cursor: firstSettlements.settlements.continueCursor },
    });
    expect(secondTransactions.transactions.page).toHaveLength(1);
    expect(secondTransactions.transactions.isDone).toBe(true);
    expect('payersAndParticipants' in secondTransactions).toBe(false);
    expect(secondTransactions.related.payers).toEqual([]);
    expect(secondTransactions.related.participants).toEqual([]);
    expect(secondSettlements.settlements.page).toHaveLength(1);
    expect(secondSettlements.settlements.isDone).toBe(true);

    const emptyTransactions = await authenticated.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: 5_000,
      endAt: 6_000,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(emptyTransactions.transactions.page).toEqual([]);
    expect(emptyTransactions.related.payers).toEqual([]);
    expect(emptyTransactions.related.participants).toEqual([]);
    expect('payersAndParticipants' in emptyTransactions).toBe(false);
  });
  it('persists a gender-matched avatar ID without exposing a catalog URL', async () => {
    const { t, authenticated } = await makeAuthenticatedUser();
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob([new Uint8Array([1])], { type: 'image/png' })),
    );
    await t.run((ctx) =>
      ctx.db.insert('avatars', {
        avatarId: 'AV1',
        gender: 'male',
        storageId,
        url: 'https://avatars.example/AV1.png',
        createdAt: 1,
        updatedAt: 1,
      }),
    );

    const updated = await authenticated.mutation(api.users.mutations.update, {
      avatarId: 'AV1',
      gender: 'male',
    });
    expect(updated.avatarId).toBe('AV1');
    const profile = await authenticated.query(api.users.queries.current, {});
    expect(profile?.avatarId).toBe('AV1');
    expect(profile?.gender).toBe('male');
    expect(profile?.avatarUrl).toBeNull();
    const groupId = await authenticated.mutation(api.groups.mutations.create, {
      name: 'Avatar group',
      currency: 'INR',
      memberUsernames: [],
      clientMutationId: 'avatar-group-create',
    });
    const group = await authenticated.query(api.groups.queries.detail, { groupId });
    expect(group?.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          avatarId: 'AV1',
          gender: 'male',
          avatarUrl: null,
        }),
      ]),
    );
    await expect(
      authenticated.mutation(api.users.mutations.update, {
        avatarId: 'AV1',
        gender: 'female',
      }),
    ).rejects.toThrow('AVATAR_GENDER_MISMATCH');
  });
  it('includes member avatars in the local group bootstrap projection', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const fixture = await t.run(async (ctx) => {
      const avatarUrl = 'https://images.example.test/member.png';
      const other = await ctx.db.insert('users', {
        identityId: 'sync-member',
        email: 'member@example.com',
        displayName: 'Sync Member',
        avatarId: 'member-avatar',
        image: avatarUrl,
      });
      const groupId = await ctx.db.insert('groups', {
        ownerId: userId,
        name: 'Shared group',
        currency: 'INR',
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId,
        role: 'owner',
        joinedAt: 1,
      });
      await ctx.db.insert('groupMembers', {
        groupId,
        userId: other,
        role: 'member',
        joinedAt: 1,
      });
      return { other, avatarUrl };
    });

    const bootstrap = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'groupMemberships',
      paginationOpts: { numItems: 20, cursor: null },
    });

    expect(bootstrap.related.members).toContainEqual(
      expect.objectContaining({
        userId: fixture.other,
        avatarId: 'member-avatar',
        avatarUrl: fixture.avatarUrl,
      }),
    );
  });

  it('maintains exact balanceMinor parity across all mutations without bumping account sync state', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();

    const otherIdentity = {
      subject: 'balance-parity-friend',
      email: 'friend@example.com',
      name: 'Friend User',
    };
    const friendId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: otherIdentity.subject,
        email: otherIdentity.email,
        displayName: otherIdentity.name,
        username: 'balancefriend',
      }),
    );

    const assertParity = async () => {
      const [legacyList, synced] = await Promise.all([
        authenticated.query(api.accounts.queries.list, {}),
        authenticated.query(api.sync.queries.bootstrapSection, {
          section: 'accounts',
          paginationOpts: { numItems: 50, cursor: null },
        }),
      ]);
      const legacyById = new Map(legacyList.map((a) => [a.id, a.balanceMinor]));
      const activeSynced = synced.page.filter((a) => a.archivedAt === undefined);
      expect(activeSynced).toHaveLength(legacyList.length);
      for (const account of activeSynced) {
        expect(account.balanceMinor).toBe(legacyById.get(account._id));
      }
      return new Map(synced.page.map((a) => [a._id, a.balanceMinor]));
    };

    // 1. Account creation initializes balanceMinor === openingBalanceMinor
    const checkingId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Checking',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 10_000n,
      isIncludedInTotal: true,
      clientMutationId: 'bal-acc-checking',
    });
    const savingsId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Savings',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 5_000n,
      isIncludedInTotal: true,
      clientMutationId: 'bal-acc-savings',
    });
    const walletId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Wallet',
      type: 'wallet',
      currency: 'INR',
      openingBalanceMinor: 2_000n,
      isIncludedInTotal: true,
      clientMutationId: 'bal-acc-wallet',
    });
    const categoryId = await authenticated.mutation(api.categories.mutations.create, {
      name: 'Food',
      clientMutationId: 'bal-cat-food',
    });

    let balances = await assertParity();
    expect(balances.get(checkingId)).toBe(10_000n);
    expect(balances.get(savingsId)).toBe(5_000n);
    expect(balances.get(walletId)).toBe(2_000n);

    // Record initial account updatedAt and account syncChanges count to verify guardrail
    const checkingBeforeTx = await t.run((ctx) => ctx.db.get(checkingId));
    const initialAccountSyncCount = (
      await authenticated.query(api.sync.queries.changes, {
        paginationOpts: { numItems: 100, cursor: null },
      })
    ).page.filter((c) => c.entityType === 'accounts').length;

    // 2. Personal create: expense, income, refund, adjustment, transfer
    const expenseId = await authenticated.mutation(api.transactions.mutations.create, {
      accountId: checkingId,
      type: 'expense',
      amountMinor: 1_200n,
      currency: 'INR',
      categoryId,
      title: 'Lunch',
      occurredAt: 1_000,
      clientMutationId: 'bal-tx-expense',
    });
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: checkingId,
      type: 'income',
      amountMinor: 3_000n,
      currency: 'INR',
      categoryId,
      title: 'Bonus',
      occurredAt: 2_000,
      clientMutationId: 'bal-tx-income',
    });
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: checkingId,
      type: 'refund',
      amountMinor: 400n,
      currency: 'INR',
      categoryId,
      title: 'Cashback',
      occurredAt: 3_000,
      clientMutationId: 'bal-tx-refund',
    });
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: checkingId,
      type: 'adjustment',
      amountMinor: 250n,
      currency: 'INR',
      title: 'Interest',
      occurredAt: 4_000,
      clientMutationId: 'bal-tx-adjustment',
    });
    const transferId = await authenticated.mutation(api.transactions.mutations.create, {
      accountId: checkingId,
      transferAccountId: savingsId,
      type: 'transfer',
      amountMinor: 2_500n,
      currency: 'INR',
      title: 'Save',
      occurredAt: 5_000,
      clientMutationId: 'bal-tx-transfer',
    });

    balances = await assertParity();
    // Checking: 10000 - 1200 + 3000 + 400 + 250 - 2500 = 9950
    // Savings: 5000 + 2500 = 7500
    expect(balances.get(checkingId)).toBe(9_950n);
    expect(balances.get(savingsId)).toBe(7_500n);

    // Guardrail: transaction writes must NOT bump accounts.updatedAt or emit accounts syncChanges
    const checkingAfterTx = await t.run((ctx) => ctx.db.get(checkingId));
    expect(checkingAfterTx?.updatedAt).toBe(checkingBeforeTx?.updatedAt);
    const afterTxAccountSyncCount = (
      await authenticated.query(api.sync.queries.changes, {
        paginationOpts: { numItems: 100, cursor: null },
      })
    ).page.filter((c) => c.entityType === 'accounts').length;
    expect(afterTxAccountSyncCount).toBe(initialAccountSyncCount);

    // 3. Edit: reassign account, change type and amount, change transfer destination
    await authenticated.mutation(api.transactions.mutations.update, {
      transactionId: expenseId,
      accountId: walletId,
      type: 'expense',
      amountMinor: 800n,
      currency: 'INR',
      categoryId,
      title: 'Lunch updated',
      occurredAt: 1_000,
      clientMutationId: 'bal-tx-expense-edit',
    });
    await authenticated.mutation(api.transactions.mutations.update, {
      transactionId: transferId,
      accountId: savingsId,
      transferAccountId: walletId,
      type: 'transfer',
      amountMinor: 1_000n,
      currency: 'INR',
      title: 'Move to wallet',
      occurredAt: 5_000,
      clientMutationId: 'bal-tx-transfer-edit',
    });
    balances = await assertParity();
    // Checking: 9950 + 1200 + 2500 = 13650
    // Savings: 7500 - 2500 - 1000 = 4000
    // Wallet: 2000 - 800 + 1000 = 2200
    expect(balances.get(checkingId)).toBe(13_650n);
    expect(balances.get(savingsId)).toBe(4_000n);
    expect(balances.get(walletId)).toBe(2_200n);

    // 4. Soft-delete and restore
    await authenticated.mutation(api.transactions.mutations.softDelete, {
      transactionId: expenseId,
      clientMutationId: 'bal-tx-expense-delete',
    });
    balances = await assertParity();
    expect(balances.get(walletId)).toBe(3_000n);

    await authenticated.mutation(api.trash.restore, {
      kind: 'transaction',
      id: String(expenseId),
    });
    balances = await assertParity();
    expect(balances.get(walletId)).toBe(2_200n);

    // 5. Bulk add, bulk edit, bulk trash
    const bulkAddResult = await authenticated.mutation(api.transactions.mutations.bulkAdd, {
      batchMutationId: '11111111-1111-4111-8111-111111111111',
      transactions: [
        {
          accountId: checkingId,
          type: 'expense',
          amountMinor: 500n,
          currency: 'INR',
          categoryId,
          title: 'Bulk 1',
          occurredAt: 6_000,
        },
        {
          accountId: checkingId,
          transferAccountId: savingsId,
          type: 'transfer',
          amountMinor: 700n,
          currency: 'INR',
          title: 'Bulk 2',
          occurredAt: 7_000,
        },
      ],
    });
    expect(bulkAddResult.ok).toBe(true);
    const bulkTx1Id = bulkAddResult.results[0]!.transactionId! as typeof expenseId;
    const bulkTx2Id = bulkAddResult.results[1]!.transactionId! as typeof expenseId;
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(12_450n);
    expect(balances.get(savingsId)).toBe(4_700n);

    const bulkTx1Doc = await t.run((ctx) => ctx.db.get(bulkTx1Id));
    await authenticated.mutation(api.transactions.mutations.bulkEdit, {
      batchMutationId: '22222222-2222-4222-8222-222222222222',
      transactions: [
        {
          transactionId: bulkTx1Id,
          expectedUpdatedAt: bulkTx1Doc!.updatedAt,
          accountId: walletId,
          type: 'income',
          amountMinor: 900n,
          currency: 'INR',
          categoryId,
          title: 'Bulk 1 edited',
          occurredAt: 6_000,
        },
      ],
    });
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(12_950n);
    expect(balances.get(walletId)).toBe(3_100n);

    await authenticated.mutation(api.transactions.mutations.bulkTrash, {
      batchMutationId: '33333333-3333-4333-8333-333333333333',
      transactionIds: [bulkTx1Id, bulkTx2Id],
    });
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(13_650n);
    expect(balances.get(savingsId)).toBe(4_000n);
    expect(balances.get(walletId)).toBe(2_200n);

    // 6. Group expense create, update with custom payers (accountAmountMinor) & account move, delete
    const groupId = await authenticated.mutation(api.groups.mutations.create, {
      name: 'Trip',
      currency: 'INR',
      memberUsernames: [],
      clientMutationId: 'bal-group-create',
    });
    await t.run((ctx) =>
      ctx.db.insert('groupMembers', {
        groupId,
        userId: friendId,
        role: 'member',
        joinedAt: Date.now(),
      }),
    );
    const groupExpenseId = await authenticated.mutation(api.groups.mutations.addExpense, {
      groupId,
      accountId: checkingId,
      title: 'Hotel',
      amountMinor: 2_000n,
      currency: 'INR',
      occurredAt: 8_000,
      participants: [
        { userId, amountMinor: 1_000n, method: 'equal' },
        { userId: friendId, amountMinor: 1_000n, method: 'equal' },
      ],
      clientMutationId: 'bal-group-add',
    });
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(11_650n);

    // Update group expense: owner only paid 600n (accountAmountMinor = 600n), friend paid 1400n, moved to savings
    await authenticated.mutation(api.groups.mutations.updateExpense, {
      transactionId: groupExpenseId,
      accountId: savingsId,
      title: 'Hotel split',
      amountMinor: 2_000n,
      currency: 'INR',
      occurredAt: 8_000,
      participants: [
        { userId, amountMinor: 1_000n, method: 'equal' },
        { userId: friendId, amountMinor: 1_000n, method: 'equal' },
      ],
      payers: [
        { userId, amountMinor: 600n },
        { userId: friendId, amountMinor: 1_400n },
      ],
      clientMutationId: 'bal-group-update',
    });
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(13_650n);
    expect(balances.get(savingsId)).toBe(3_400n);

    await authenticated.mutation(api.groups.mutations.deleteExpense, {
      transactionId: groupExpenseId,
      clientMutationId: 'bal-group-delete',
    });
    balances = await assertParity();
    expect(balances.get(savingsId)).toBe(4_000n);

    // 7. Category archive with deleteTransactions: true and category restore
    await authenticated.mutation(api.categories.mutations.archive, {
      categoryId,
      deleteTransactions: true,
      clientMutationId: 'bal-cat-archive',
    });
    await assertParity();

    await authenticated.mutation(api.trash.restore, {
      kind: 'category',
      id: String(categoryId),
    });
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(13_650n);
    expect(balances.get(walletId)).toBe(2_200n);

    // 8. Opening balance update
    await authenticated.mutation(api.accounts.mutations.updateDetails, {
      accountId: checkingId,
      name: 'Checking',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 15_000n,
      isIncludedInTotal: true,
      clientMutationId: 'bal-acc-opening-update',
    });
    balances = await assertParity();
    // +5000 opening balance delta => 13650 + 5000 = 18650
    expect(balances.get(checkingId)).toBe(18_650n);

    // 9. Purging a trashed account reverses transfers on remaining active counterpart accounts
    const tempAccountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Temp',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 5_000n,
      isIncludedInTotal: true,
      clientMutationId: 'bal-acc-temp',
    });
    // Outgoing transfer from Temp -> Checking (+1000 to Checking)
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: tempAccountId,
      transferAccountId: checkingId,
      type: 'transfer',
      amountMinor: 1_000n,
      currency: 'INR',
      title: 'From temp',
      occurredAt: 9_000,
      clientMutationId: 'bal-tx-temp-out',
    });
    // Incoming transfer from Savings -> Temp (-600 from Savings)
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: savingsId,
      transferAccountId: tempAccountId,
      type: 'transfer',
      amountMinor: 600n,
      currency: 'INR',
      title: 'To temp',
      occurredAt: 9_500,
      clientMutationId: 'bal-tx-temp-in',
    });
    balances = await assertParity();
    expect(balances.get(checkingId)).toBe(19_650n);
    expect(balances.get(savingsId)).toBe(3_400n);

    vi.useFakeTimers();
    await authenticated.mutation(api.accounts.mutations.archive, {
      accountId: tempAccountId,
      clientMutationId: 'bal-acc-temp-archive',
    });
    await authenticated.mutation(api.trash.purge, {
      kind: 'account',
      id: String(tempAccountId),
    });
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
    balances = await assertParity();
    // Both transfers purged -> Checking returns to 18650, Savings returns to 4000
    expect(balances.get(checkingId)).toBe(18_650n);
    expect(balances.get(savingsId)).toBe(4_000n);
  });

  it('backfills balanceMinor idempotently without bumping updatedAt or syncChanges', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const { accA, accB } = await t.run(async (ctx) => {
      const a = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy A',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 10_000n,
        isIncludedInTotal: true,
        createdAt: 100,
        updatedAt: 100,
      });
      const b = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy B',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 2_000n,
        balanceMinor: 999_999n, // stale value
        isIncludedInTotal: true,
        createdAt: 100,
        updatedAt: 100,
      });
      // Posted expense with accountAmountMinor
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: a,
        type: 'expense',
        amountMinor: 3_000n,
        accountAmountMinor: 1_500n,
        currency: 'INR',
        title: 'Group dinner',
        occurredAt: 200,
        status: 'posted',
        createdAt: 200,
        updatedAt: 200,
      });
      // Posted transfer A -> B
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: a,
        transferAccountId: String(b),
        type: 'transfer',
        amountMinor: 2_500n,
        currency: 'INR',
        title: 'Transfer',
        occurredAt: 300,
        status: 'posted',
        createdAt: 300,
        updatedAt: 300,
      });
      // Soft-deleted & pending transactions (must be ignored)
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: a,
        type: 'expense',
        amountMinor: 5_000n,
        currency: 'INR',
        title: 'Deleted',
        occurredAt: 400,
        status: 'posted',
        deletedAt: 450,
        createdAt: 400,
        updatedAt: 450,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: b,
        type: 'income',
        amountMinor: 5_000n,
        currency: 'INR',
        title: 'Pending',
        occurredAt: 500,
        status: 'pending',
        createdAt: 500,
        updatedAt: 500,
      });
      return { accA: a, accB: b };
    });

    let cursor: string | null = null;
    let totalUpdated = 0;
    do {
      const step: { cursor: string | null; done: boolean; updated: number; skipped: number } =
        await t.mutation(internal.migrations.backfillAccountBalances, { cursor });
      totalUpdated += step.updated;
      cursor = step.done ? null : step.cursor;
    } while (cursor !== null);
    expect(totalUpdated).toBe(2);

    const [docA, docB, synced, syncChanges] = await Promise.all([
      t.run((ctx) => ctx.db.get(accA)),
      t.run((ctx) => ctx.db.get(accB)),
      authenticated.query(api.sync.queries.bootstrapSection, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
      t.run((ctx) => ctx.db.query('syncChanges').collect()),
    ]);
    // A: 10000 - 1500 - 2500 = 6000; B: 2000 + 2500 = 4500
    expect(docA?.balanceMinor).toBe(6_000n);
    expect(docB?.balanceMinor).toBe(4_500n);
    expect(docA?.updatedAt).toBe(100);
    expect(docB?.updatedAt).toBe(100);
    expect(syncChanges).toHaveLength(0);
    expect(new Map(synced.page.map((a) => [a._id, a.balanceMinor]))).toEqual(
      new Map([
        [accA, 6_000n],
        [accB, 4_500n],
      ]),
    );

    // Re-running backfill is a no-op
    const rerun = await t.mutation(internal.migrations.backfillAccountBalances, { cursor: null });
    expect(rerun.updated).toBe(0);
    expect(rerun.skipped).toBe(2);
    expect(rerun.done).toBe(true);
  });

  it('keeps bootstrapSection(accounts) document reads O(page_size + accountMembers) regardless of transaction count', async () => {
    const { t, userId } = await makeAuthenticatedUser();
    const accountIds = await t.run(async (ctx) => {
      const ids = [];
      for (let i = 0; i < 5; i += 1) {
        ids.push(
          await ctx.db.insert('accounts', {
            ownerId: userId,
            name: `Account ${i}`,
            type: 'bank',
            currency: 'INR',
            openingBalanceMinor: 100_000n,
            balanceMinor: 100_000n,
            isIncludedInTotal: true,
            createdAt: 100 + i,
            updatedAt: 100 + i,
          }),
        );
      }
      for (let i = 0; i < 1_000; i += 1) {
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: ids[i % ids.length]!,
          type: 'expense',
          amountMinor: 100n,
          currency: 'INR',
          title: `Tx ${i}`,
          occurredAt: 1_000 + i,
          status: 'posted',
          createdAt: 1_000 + i,
          updatedAt: 1_000 + i,
        });
      }
      return ids;
    });

    const readsByTable = new Map<string, number>();
    const bump = (table: string, count: number) =>
      readsByTable.set(table, (readsByTable.get(table) ?? 0) + count);

    const page = await t.run(async (ctx) => {
      const wrapQuery = (table: string, q: unknown): unknown =>
        new Proxy(q as object, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function') return value;
            if (prop === 'collect') {
              return async (...args: unknown[]) => {
                const rows = (await value.apply(target, args)) as unknown[];
                bump(table, rows.length);
                return rows;
              };
            }
            if (prop === 'paginate') {
              return async (...args: unknown[]) => {
                const result = (await value.apply(target, args)) as { page: unknown[] };
                bump(table, result.page.length);
                return result;
              };
            }
            if (prop === 'unique' || prop === 'first') {
              return async (...args: unknown[]) => {
                const row = await value.apply(target, args);
                if (row !== null) bump(table, 1);
                return row;
              };
            }
            return (...args: unknown[]) => wrapQuery(table, value.apply(target, args));
          },
        });

      const instrumentedDb = new Proxy(ctx.db, {
        get(target, prop, receiver) {
          if (prop === 'query') {
            return (table: string) => wrapQuery(table, target.query(table as never));
          }
          if (prop === 'get') {
            return async (id: unknown) => {
              const row = await target.get(id as never);
              if (row !== null) bump('_get', 1);
              return row;
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const instrumentedCtx = {
        ...ctx,
        db: instrumentedDb,
        auth: {
          getUserIdentity: async () => ({
            subject: 'sync-contract-user',
            email: 'sync@example.com',
            name: 'Sync User',
          }),
        },
      };

      const handler = (
        bootstrapSection as unknown as {
          _handler: (
            c: unknown,
            args: { section: 'accounts'; paginationOpts: { numItems: number; cursor: null } },
          ) => Promise<{ page: Array<{ _id: string; balanceMinor: bigint }> }>;
        }
      )._handler;
      return handler(instrumentedCtx, {
        section: 'accounts',
        paginationOpts: { numItems: 5, cursor: null },
      });
    });

    expect(page.page).toHaveLength(accountIds.length);
    expect(readsByTable.get('transactions') ?? 0).toBe(0);
    expect(readsByTable.get('accounts')).toBe(5);
    const totalReads = [...readsByTable.values()].reduce((sum, n) => sum + n, 0);
    expect(totalReads).toBeLessThan(25);
  });

  it('skips split table queries for personal transactions while preserving mixed and group payloads', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Personal Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const now = Date.now();
    await t.run(async (ctx) => {
      for (let i = 0; i < 500; i += 1) {
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId,
          type: 'expense',
          amountMinor: 100n,
          currency: 'INR',
          title: `Personal ${i}`,
          occurredAt: now - 10_000 - i,
          status: 'posted',
          createdAt: now - 10_000 - i,
          updatedAt: now - 10_000 - i,
        });
      }
    });

    const queriesByTable = new Map<string, number>();
    const bumpQuery = (table: string) =>
      queriesByTable.set(table, (queriesByTable.get(table) ?? 0) + 1);

    const bootstrapHandler = (
      bootstrapTransactions as unknown as {
        _handler: (
          c: unknown,
          args: { windowDays: -1; paginationOpts: { numItems: number; cursor: string | null } },
        ) => Promise<{
          page: Array<{ _id: string }>;
          isDone: boolean;
          continueCursor: string;
          related: {
            accounts: unknown[];
            payers: unknown[];
            participants: unknown[];
            people: unknown[];
          };
        }>;
      }
    )._handler;

    let cursor: string | null = null;
    let totalRows = 0;
    let pages = 0;
    do {
      const page = await t.run(async (ctx) => {
        let authDone = false;
        const wrapQuery = (table: string, q: unknown): unknown =>
          new Proxy(q as object, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver);
              if (typeof value !== 'function') return value;
              if (
                prop === 'collect' ||
                prop === 'paginate' ||
                prop === 'unique' ||
                prop === 'first' ||
                prop === 'take'
              ) {
                return async (...args: unknown[]) => {
                  const isAuth =
                    !authDone && (table === 'users' || table === 'accountRestrictions');
                  if (!isAuth) bumpQuery(table);
                  try {
                    return await value.apply(target, args);
                  } finally {
                    if (table === 'accountRestrictions') authDone = true;
                  }
                };
              }
              return (...args: unknown[]) => wrapQuery(table, value.apply(target, args));
            },
          });
        const instrumentedDb = new Proxy(ctx.db, {
          get(target, prop, receiver) {
            if (prop === 'query') {
              return (table: string) => wrapQuery(table, target.query(table as never));
            }
            return Reflect.get(target, prop, receiver);
          },
        });
        return bootstrapHandler(
          {
            ...ctx,
            db: instrumentedDb,
            auth: {
              getUserIdentity: async () => ({
                subject: 'sync-contract-user',
                email: 'sync@example.com',
                name: 'Sync User',
              }),
            },
          },
          { windowDays: -1, paginationOpts: { numItems: 100, cursor } },
        );
      });
      totalRows += page.page.length;
      pages += 1;
      expect(page.related.payers).toEqual([]);
      expect(page.related.participants).toEqual([]);
      expect(page.related.people).toEqual([]);
      expect(page.related.accounts).toHaveLength(1);
      cursor = page.isDone ? null : page.continueCursor;
    } while (cursor !== null);

    expect(totalRows).toBe(500);
    expect(pages).toBe(5);
    expect(queriesByTable.get('expensePayers') ?? 0).toBe(0);
    expect(queriesByTable.get('expenseParticipants') ?? 0).toBe(0);
    expect(queriesByTable.get('transactionTags')).toBe(500);
    expect(queriesByTable.get('receipts')).toBe(500);
    expect(queriesByTable.get('transactions')).toBe(5);
    const totalPostAuthQueries = [...queriesByTable.values()].reduce((sum, n) => sum + n, 0);
    expect(totalPostAuthQueries).toBe(1_005);

    // Mixed personal + group transactions via transactionRange still hydrate group splits
    const groupId = await authenticated.mutation(api.groups.mutations.create, {
      name: 'Mixed group',
      currency: 'INR',
      memberUsernames: [],
      clientMutationId: 'mixed-sync-group',
    });
    const mixedIds = await t.run(async (ctx) => {
      const friendId = await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'mixed-sync-friend',
        email: 'mixed-friend@example.com',
        displayName: 'Mixed Friend',
      });
      const personalTxId = await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId,
        type: 'expense',
        amountMinor: 200n,
        currency: 'INR',
        title: 'Mixed personal',
        occurredAt: 50_000,
        status: 'posted',
        createdAt: 50_000,
        updatedAt: 50_000,
      });
      const groupTxId = await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId,
        groupId: String(groupId),
        type: 'expense',
        amountMinor: 400n,
        currency: 'INR',
        title: 'Mixed group expense',
        occurredAt: 51_000,
        status: 'posted',
        createdAt: 51_000,
        updatedAt: 51_000,
      });
      await ctx.db.insert('expensePayers', {
        transactionId: groupTxId,
        userId,
        amountMinor: 400n,
      });
      await ctx.db.insert('expenseParticipants', {
        transactionId: groupTxId,
        userId,
        amountMinor: 200n,
        method: 'equal',
      });
      await ctx.db.insert('expenseParticipants', {
        transactionId: groupTxId,
        userId: friendId,
        amountMinor: 200n,
        method: 'equal',
      });
      return { friendId, personalTxId, groupTxId };
    });

    const mixedQueries = new Map<string, number>();
    const rangeHandler = (
      transactionRange as unknown as {
        _handler: (
          c: unknown,
          args: {
            startAt: number;
            endAt: number;
            paginationOpts: { numItems: number; cursor: null };
          },
        ) => Promise<{
          page: Array<{ _id: string }>;
          related: {
            groups: Array<{ _id: string }>;
            payers: Array<{ transactionId: string }>;
            participants: Array<{ transactionId: string; userId: string }>;
            people: Array<{ _id: string; displayName?: string }>;
          };
        }>;
      }
    )._handler;
    const mixedPage = await t.run(async (ctx) => {
      let authDone = false;
      const wrapQuery = (table: string, q: unknown): unknown =>
        new Proxy(q as object, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function') return value;
            if (
              prop === 'collect' ||
              prop === 'paginate' ||
              prop === 'unique' ||
              prop === 'first' ||
              prop === 'take'
            ) {
              return async (...args: unknown[]) => {
                const isAuth = !authDone && (table === 'users' || table === 'accountRestrictions');
                if (!isAuth) mixedQueries.set(table, (mixedQueries.get(table) ?? 0) + 1);
                try {
                  return await value.apply(target, args);
                } finally {
                  if (table === 'accountRestrictions') authDone = true;
                }
              };
            }
            return (...args: unknown[]) => wrapQuery(table, value.apply(target, args));
          },
        });
      const instrumentedDb = new Proxy(ctx.db, {
        get(target, prop, receiver) {
          if (prop === 'query') {
            return (table: string) => wrapQuery(table, target.query(table as never));
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      return rangeHandler(
        {
          ...ctx,
          db: instrumentedDb,
          auth: {
            getUserIdentity: async () => ({
              subject: 'sync-contract-user',
              email: 'sync@example.com',
              name: 'Sync User',
            }),
          },
        },
        { startAt: 49_000, endAt: 52_000, paginationOpts: { numItems: 10, cursor: null } },
      );
    });

    expect(mixedPage.page.map((row) => row._id)).toEqual([
      mixedIds.personalTxId,
      mixedIds.groupTxId,
    ]);
    // Only the 1 group transaction queried expensePayers and expenseParticipants
    expect(mixedQueries.get('expensePayers')).toBe(1);
    expect(mixedQueries.get('expenseParticipants')).toBe(1);
    expect(mixedPage.related.groups.map((g) => g._id)).toEqual([groupId]);
    expect(mixedPage.related.payers).toHaveLength(1);
    expect(mixedPage.related.participants).toHaveLength(2);
    expect(mixedPage.related.people).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ _id: userId, displayName: 'Sync User' }),
        expect.objectContaining({ _id: mixedIds.friendId, displayName: 'Mixed Friend' }),
      ]),
    );
  });

  it('deduplicates user and avatar lookups, parallelizes invites, and bounds settlements in groupMemberships bootstrap', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Settlement Account',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });

    const fixture = await t.run(async (ctx) => {
      // Give the primary user an avatarStorageId and create 7 more unique users (8 total)
      const primaryAvatarId = await ctx.storage.store(
        new Blob([new Uint8Array([1])], { type: 'image/png' }),
      );
      await ctx.db.patch(userId, { avatarStorageId: primaryAvatarId });

      const allUserIds = [userId];
      for (let u = 1; u < 8; u += 1) {
        const storageId = await ctx.storage.store(
          new Blob([new Uint8Array([u + 1])], { type: 'image/png' }),
        );
        const uid = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: `group-bootstrap-user-${u}`,
          email: `group-user-${u}@example.com`,
          displayName: `Group User ${u}`,
          username: `groupuser${u}`,
          avatarStorageId: storageId,
        });
        allUserIds.push(uid);
      }

      const groupIds = [];
      for (let g = 0; g < 20; g += 1) {
        const gid = await ctx.db.insert('groups', {
          ownerId: userId,
          name: `Shared Group ${g}`,
          currency: 'INR',
          createdAt: 1_000 + g,
          updatedAt: 1_000 + g,
        });
        groupIds.push(gid);
        for (const uid of allUserIds) {
          await ctx.db.insert('groupMembers', {
            groupId: gid,
            userId: uid,
            role: uid === userId ? 'owner' : 'member',
            joinedAt: 1_000 + g,
          });
        }
        await ctx.db.insert('groupInvites', {
          groupId: gid,
          inviterId: userId,
          inviteeEmail: `invitee-${g}@example.com`,
          status: 'pending',
          createdAt: 1_000 + g,
        });
      }

      // Insert 120 settlements on the first group to verify MAX_PAGE_SIZE (100) desc cap
      const firstGroupId = groupIds[0]!;
      for (let s = 1; s <= 120; s += 1) {
        await ctx.db.insert('settlements', {
          groupId: firstGroupId,
          fromUserId: userId,
          toUserId: allUserIds[1]!,
          amountMinor: BigInt(s * 100),
          currency: 'INR',
          accountId,
          occurredAt: s * 1_000,
          createdAt: s * 1_000,
        });
      }

      return { allUserIds, groupIds, firstGroupId };
    });

    const userIdSet = new Set<string>(fixture.allUserIds);
    let userGets = 0;
    let storageGetUrls = 0;
    let postAuthWaves = 0;
    let inFlightDbOps = 0;

    const result = await t.run(async (ctx) => {
      let authDone = false;
      const trackDb = async <T>(
        isAuth: boolean,
        completesAuth: boolean,
        fn: () => Promise<T>,
      ): Promise<T> => {
        if (!isAuth && authDone) {
          if (inFlightDbOps === 0) postAuthWaves += 1;
          inFlightDbOps += 1;
        }
        try {
          return await fn();
        } finally {
          if (completesAuth) {
            authDone = true;
          } else if (!isAuth && authDone) {
            inFlightDbOps -= 1;
          }
        }
      };

      const wrapQuery = (table: string, q: unknown): unknown =>
        new Proxy(q as object, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function') return value;
            if (
              prop === 'collect' ||
              prop === 'paginate' ||
              prop === 'unique' ||
              prop === 'first' ||
              prop === 'take'
            ) {
              return (...args: unknown[]) => {
                const isAuth = !authDone && (table === 'users' || table === 'accountRestrictions');
                return trackDb(
                  isAuth,
                  isAuth && table === 'accountRestrictions',
                  () => value.apply(target, args) as Promise<unknown>,
                );
              };
            }
            return (...args: unknown[]) => wrapQuery(table, value.apply(target, args));
          },
        });

      const instrumentedDb = new Proxy(ctx.db, {
        get(target, prop, receiver) {
          if (prop === 'query') {
            return (table: string) => wrapQuery(table, target.query(table as never));
          }
          if (prop === 'get') {
            return (id: unknown) => {
              if (typeof id === 'string' && userIdSet.has(id)) userGets += 1;
              return trackDb(false, false, () => target.get(id as never));
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const instrumentedStorage = new Proxy(ctx.storage, {
        get(target, prop, receiver) {
          if (prop === 'getUrl') {
            return (id: unknown) => {
              storageGetUrls += 1;
              return target.getUrl(id as never);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const handler = (
        bootstrapSection as unknown as {
          _handler: (
            c: unknown,
            args: {
              section: 'groupMemberships';
              paginationOpts: { numItems: number; cursor: null };
            },
          ) => Promise<{
            page: unknown[];
            related: {
              groups: unknown[];
              members: Array<{
                userId: string;
                displayName: string;
                avatarUrl: string | null;
              }>;
              invites: unknown[];
              expenses: unknown[];
              settlements: Array<{ groupId: string; occurredAt: number }>;
            };
          }>;
        }
      )._handler;

      return handler(
        {
          ...ctx,
          db: instrumentedDb,
          storage: instrumentedStorage,
          auth: {
            getUserIdentity: async () => ({
              subject: 'sync-contract-user',
              email: 'sync@example.com',
              name: 'Sync User',
            }),
          },
        },
        { section: 'groupMemberships', paginationOpts: { numItems: 20, cursor: null } },
      );
    });

    expect(postAuthWaves).toBe(3);
    expect(userGets).toBe(8);
    expect(storageGetUrls).toBe(8);
    expect(result.related.groups).toHaveLength(20);
    expect(result.related.members).toHaveLength(160);
    expect(result.related.invites).toHaveLength(20);
    for (const member of result.related.members) {
      expect(member.avatarUrl).toBeTruthy();
      expect(member.displayName).not.toBe('Finapp user');
    }
    const firstGroupSettlements = result.related.settlements.filter(
      (s) => s.groupId === fixture.firstGroupId,
    );
    expect(firstGroupSettlements).toHaveLength(100);
    expect(firstGroupSettlements[0]?.occurredAt).toBe(120_000);
    expect(firstGroupSettlements.at(-1)?.occurredAt).toBe(21_000);
  });

  it('runs groupTransactionRange in 3 post-auth waves without duplicate group or member profile reads', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Group Range Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const groupId = await authenticated.mutation(api.groups.mutations.create, {
      name: 'Wave Test Group',
      currency: 'INR',
      memberUsernames: [],
      clientMutationId: 'wave-test-group-create',
    });

    const fixture = await t.run(async (ctx) => {
      const primaryAvatar = await ctx.storage.store(
        new Blob([new Uint8Array([10])], { type: 'image/png' }),
      );
      await ctx.db.patch(userId, { avatarStorageId: primaryAvatar });

      const memberIds = [userId];
      for (let i = 1; i <= 3; i += 1) {
        const avatarStorageId = await ctx.storage.store(
          new Blob([new Uint8Array([10 + i])], { type: 'image/png' }),
        );
        const uid = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: `wave-member-${i}`,
          email: `wave-member-${i}@example.com`,
          displayName: `Wave Member ${i}`,
          username: `wavemember${i}`,
          avatarStorageId,
        });
        memberIds.push(uid);
        await ctx.db.insert('groupMembers', {
          groupId,
          userId: uid,
          role: 'member',
          joinedAt: 1_000,
        });
      }

      for (let tx = 0; tx < 5; tx += 1) {
        const txId = await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId,
          groupId: String(groupId),
          type: 'expense',
          amountMinor: 400n,
          currency: 'INR',
          title: `Group tx ${tx}`,
          occurredAt: 10_000 + tx * 100,
          status: 'posted',
          createdAt: 10_000 + tx * 100,
          updatedAt: 10_000 + tx * 100,
        });
        await ctx.db.insert('expensePayers', {
          transactionId: txId,
          userId,
          amountMinor: 400n,
        });
        for (const uid of memberIds) {
          await ctx.db.insert('expenseParticipants', {
            transactionId: txId,
            userId: uid,
            amountMinor: 100n,
            method: 'equal',
          });
        }
      }

      return { memberIds };
    });

    const memberIdSet = new Set<string>(fixture.memberIds);
    let groupGets = 0;
    let userGets = 0;
    let storageGetUrls = 0;
    let postAuthWaves = 0;
    let inFlightDbOps = 0;

    const result = await t.run(async (ctx) => {
      let authDone = false;
      const trackDb = async <T>(
        isAuth: boolean,
        completesAuth: boolean,
        fn: () => Promise<T>,
      ): Promise<T> => {
        if (!isAuth && authDone) {
          if (inFlightDbOps === 0) postAuthWaves += 1;
          inFlightDbOps += 1;
        }
        try {
          return await fn();
        } finally {
          if (completesAuth) {
            authDone = true;
          } else if (!isAuth && authDone) {
            inFlightDbOps -= 1;
          }
        }
      };

      const wrapQuery = (table: string, q: unknown): unknown =>
        new Proxy(q as object, {
          get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function') return value;
            if (
              prop === 'collect' ||
              prop === 'paginate' ||
              prop === 'unique' ||
              prop === 'first' ||
              prop === 'take'
            ) {
              return (...args: unknown[]) => {
                const isAuth = !authDone && (table === 'users' || table === 'accountRestrictions');
                return trackDb(
                  isAuth,
                  isAuth && table === 'accountRestrictions',
                  () => value.apply(target, args) as Promise<unknown>,
                );
              };
            }
            return (...args: unknown[]) => wrapQuery(table, value.apply(target, args));
          },
        });

      const instrumentedDb = new Proxy(ctx.db, {
        get(target, prop, receiver) {
          if (prop === 'query') {
            return (table: string) => wrapQuery(table, target.query(table as never));
          }
          if (prop === 'get') {
            return (id: unknown) => {
              if (id === groupId) groupGets += 1;
              if (typeof id === 'string' && memberIdSet.has(id)) userGets += 1;
              return trackDb(false, false, () => target.get(id as never));
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const instrumentedStorage = new Proxy(ctx.storage, {
        get(target, prop, receiver) {
          if (prop === 'getUrl') {
            return (id: unknown) => {
              storageGetUrls += 1;
              return target.getUrl(id as never);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const handler = (
        groupTransactionRange as unknown as {
          _handler: (
            c: unknown,
            args: {
              groupId: typeof groupId;
              startAt: number;
              endAt: number;
              paginationOpts: { numItems: number; cursor: null };
            },
          ) => Promise<{
            group: { _id: string } | null;
            groupMembers: Array<{ userId: string; displayName: string; avatarUrl: string | null }>;
            transactions: { page: unknown[] };
            related: {
              groups: Array<{ _id: string }>;
              payers: unknown[];
              participants: unknown[];
              people: Array<{ _id: string; displayName?: string; avatarUrl: string | null }>;
            };
          }>;
        }
      )._handler;

      return handler(
        {
          ...ctx,
          db: instrumentedDb,
          storage: instrumentedStorage,
          auth: {
            getUserIdentity: async () => ({
              subject: 'sync-contract-user',
              email: 'sync@example.com',
              name: 'Sync User',
            }),
          },
        },
        {
          groupId,
          startAt: 0,
          endAt: 20_000,
          paginationOpts: { numItems: 20, cursor: null },
        },
      );
    });

    expect(postAuthWaves).toBe(3);
    expect(groupGets).toBe(1);
    expect(userGets).toBe(4);
    expect(storageGetUrls).toBe(4);
    expect(result.group?._id).toBe(groupId);
    expect(result.groupMembers).toHaveLength(4);
    expect(result.transactions.page).toHaveLength(5);
    expect(result.related.groups.map((g) => g._id)).toEqual([groupId]);
    expect(result.related.payers).toHaveLength(5);
    expect(result.related.participants).toHaveLength(20);
    expect(result.related.people).toHaveLength(4);
    for (const person of result.related.people) {
      expect(person.avatarUrl).toBeTruthy();
    }
  });

  it('excludes other users private categories from groupTransactionRange related.categories', async () => {
    const { t, userId: victimId, authenticated: victim } = await makeAuthenticatedUser();
    const memberIdentity = {
      subject: 'sync-group-member',
      email: 'group-member@example.com',
      name: 'Group Member',
    };
    const memberId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: memberIdentity.subject,
        email: memberIdentity.email,
        displayName: memberIdentity.name,
      }),
    );
    const member = t.withIdentity(memberIdentity);

    const canaryNote = 'Private monthly budget note for victim only';
    const victimCategoryId = await victim.mutation(api.categories.mutations.create, {
      name: 'Private Dining',
      notes: canaryNote,
      monthlyLimitMinor: 50_000n,
      limitCurrency: 'INR',
      limitAlertPercent: 75,
      clientMutationId: 'cat-privacy-create',
    });

    const groupId = await victim.mutation(api.groups.mutations.create, {
      name: 'Shared Dinner Group',
      currency: 'INR',
      memberUsernames: [],
      clientMutationId: 'cat-privacy-group',
    });
    await t.run((ctx) =>
      ctx.db.insert('groupMembers', {
        groupId,
        userId: memberId,
        role: 'member',
        joinedAt: 1_000,
      }),
    );

    const accountId = await victim.mutation(api.accounts.mutations.create, {
      name: 'Victim Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 100_000n,
      isIncludedInTotal: true,
      clientMutationId: 'cat-privacy-account',
    });

    await victim.mutation(api.groups.mutations.addExpense, {
      groupId,
      accountId,
      categoryId: victimCategoryId,
      title: 'Team dinner',
      amountMinor: 4_000n,
      currency: 'INR',
      occurredAt: 10_000,
      participants: [
        { userId: victimId, amountMinor: 2_000n, method: 'equal' },
        { userId: memberId, amountMinor: 2_000n, method: 'equal' },
      ],
      clientMutationId: 'cat-privacy-expense',
    });

    // Other group member sees the group transaction but must NOT receive victim's private category
    const memberResult = await member.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: 0,
      endAt: 20_000,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(memberResult.transactions.page).toHaveLength(1);
    const leaked = memberResult.related.categories.find(
      (cat) => cat._id === victimCategoryId || cat.ownerId === victimId || cat.notes === canaryNote,
    );
    expect(leaked).toBeUndefined();
    expect(memberResult.related.categories).toEqual([]);

    // Expense creator still receives their own category
    const victimResult = await victim.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: 0,
      endAt: 20_000,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(victimResult.transactions.page).toHaveLength(1);
    expect(victimResult.related.categories).toEqual([
      expect.objectContaining({
        _id: victimCategoryId,
        ownerId: victimId,
        notes: canaryNote,
        monthlyLimitMinor: 50_000n,
        limitCurrency: 'INR',
        limitAlertPercent: 75,
      }),
    ]);

    // Transactions with no categoryId or a deleted category omit them cleanly
    const deletedCategoryId = await victim.mutation(api.categories.mutations.create, {
      name: 'Temp Category',
      clientMutationId: 'cat-privacy-temp',
    });
    await victim.mutation(api.groups.mutations.addExpense, {
      groupId,
      accountId,
      categoryId: deletedCategoryId,
      title: 'Deleted category dinner',
      amountMinor: 1_000n,
      currency: 'INR',
      occurredAt: 12_000,
      participants: [
        { userId: victimId, amountMinor: 500n, method: 'equal' },
        { userId: memberId, amountMinor: 500n, method: 'equal' },
      ],
      clientMutationId: 'cat-privacy-expense-deleted-cat',
    });
    await victim.mutation(api.groups.mutations.addExpense, {
      groupId,
      accountId,
      title: 'Uncategorized dinner',
      amountMinor: 1_000n,
      currency: 'INR',
      occurredAt: 14_000,
      participants: [
        { userId: victimId, amountMinor: 500n, method: 'equal' },
        { userId: memberId, amountMinor: 500n, method: 'equal' },
      ],
      clientMutationId: 'cat-privacy-expense-no-cat',
    });
    await t.run((ctx) => ctx.db.delete(deletedCategoryId));

    const victimAfterDelete = await victim.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: 0,
      endAt: 20_000,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(victimAfterDelete.transactions.page).toHaveLength(3);
    expect(victimAfterDelete.related.categories.map((cat) => cat._id)).toEqual([victimCategoryId]);
  });

  it('scopes groupInvites in bootstrapSection and related categories in groupTransactionRange to the caller', async () => {
    const { t, userId: ownerId, authenticated: owner } = await makeAuthenticatedUser();
    const memberIdentity = {
      subject: 'sync-scoped-member',
      email: 'scoped-member@example.com',
      name: 'Scoped Member',
    };
    const thirdPartyEmail = 'third-party-secret@example.com';
    const thirdPartyPhone = '+15550199999';
    const occurredAt = 10_000;

    const { memberId, groupId, ownerCategoryId, memberCategoryId, memberInviteId } = await t.run(
      async (ctx) => {
        const mId = await ctx.db.insert('users', {
          emailVerificationTime: 1,
          identityId: memberIdentity.subject,
          email: memberIdentity.email,
          displayName: memberIdentity.name,
        });
        const gId = await ctx.db.insert('groups', {
          ownerId,
          name: 'Scoped sync group',
          currency: 'INR',
          createdAt: 1,
          updatedAt: 1,
        });
        await ctx.db.insert('groupMembers', {
          groupId: gId,
          userId: ownerId,
          role: 'owner',
          joinedAt: 1,
        });
        await ctx.db.insert('groupMembers', {
          groupId: gId,
          userId: mId,
          role: 'member',
          joinedAt: 2,
        });
        await ctx.db.insert('groupInvites', {
          groupId: gId,
          inviterId: ownerId,
          inviteeEmail: thirdPartyEmail,
          inviteePhone: thirdPartyPhone,
          status: 'pending',
          createdAt: 3,
        });
        const mInviteId = await ctx.db.insert('groupInvites', {
          groupId: gId,
          inviterId: ownerId,
          inviteeEmail: memberIdentity.email,
          inviteeUserId: mId,
          status: 'accepted',
          createdAt: 2,
        });
        const ownerAccId = await ctx.db.insert('accounts', {
          ownerId,
          name: 'Owner Cash',
          type: 'cash',
          currency: 'INR',
          openingBalanceMinor: 0n,
          balanceMinor: 0n,
          isIncludedInTotal: true,
          createdAt: 1,
          updatedAt: 1,
        });
        const memberAccId = await ctx.db.insert('accounts', {
          ownerId: mId,
          name: 'Member Cash',
          type: 'cash',
          currency: 'INR',
          openingBalanceMinor: 0n,
          balanceMinor: 0n,
          isIncludedInTotal: true,
          createdAt: 1,
          updatedAt: 1,
        });
        const ownerCatId = await ctx.db.insert('categories', {
          ownerId,
          name: 'Private Owner Category',
          notes: 'Secret budget note',
          monthlyLimitMinor: 50_000n,
          limitCurrency: 'INR',
          limitAlertPercent: 75,
          isSystem: false,
          sortOrder: 0,
          createdAt: 1,
          updatedAt: 1,
        });
        const memberCatId = await ctx.db.insert('categories', {
          ownerId: mId,
          name: 'Member Own Category',
          notes: 'Member private note',
          monthlyLimitMinor: 20_000n,
          limitCurrency: 'INR',
          limitAlertPercent: 80,
          isSystem: false,
          sortOrder: 0,
          createdAt: 1,
          updatedAt: 1,
        });
        await ctx.db.insert('transactions', {
          ownerId,
          accountId: ownerAccId,
          categoryId: String(ownerCatId),
          type: 'expense',
          amountMinor: 1_000n,
          currency: 'INR',
          groupId: String(gId),
          title: 'Owner group expense',
          occurredAt,
          status: 'posted',
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
        await ctx.db.insert('transactions', {
          ownerId: mId,
          accountId: memberAccId,
          categoryId: String(memberCatId),
          type: 'expense',
          amountMinor: 500n,
          currency: 'INR',
          groupId: String(gId),
          title: 'Member group expense',
          occurredAt: occurredAt + 1_000,
          status: 'posted',
          createdAt: occurredAt + 1_000,
          updatedAt: occurredAt + 1_000,
        });
        return {
          memberId: mId,
          groupId: gId,
          ownerCategoryId: ownerCatId,
          memberCategoryId: memberCatId,
          memberInviteId: mInviteId,
        };
      },
    );

    const member = t.withIdentity(memberIdentity);

    const memberBootstrap = await member.query(api.sync.queries.bootstrapSection, {
      section: 'groupMemberships',
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(
      memberBootstrap.related.invites.filter(
        (inv) => inv.inviteeEmail === thirdPartyEmail || inv.inviteePhone === thirdPartyPhone,
      ),
    ).toEqual([]);
    expect(memberBootstrap.related.invites).toEqual([
      expect.objectContaining({
        _id: memberInviteId,
        inviteeUserId: memberId,
      }),
    ]);

    const ownerBootstrap = await owner.query(api.sync.queries.bootstrapSection, {
      section: 'groupMemberships',
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(ownerBootstrap.related.invites).toHaveLength(2);

    const range = await member.query(api.sync.queries.groupTransactionRange, {
      groupId,
      startAt: occurredAt - 60_000,
      endAt: occurredAt + 60_000,
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(range.transactions.page).toHaveLength(2);
    expect(range.transactions.page.map((tx) => tx.categoryId)).toEqual(
      expect.arrayContaining([String(ownerCategoryId), String(memberCategoryId)]),
    );
    expect(range.related.categories.filter((cat) => cat.ownerId === ownerId)).toEqual([]);
    expect(range.related.categories).toEqual([
      expect.objectContaining({
        _id: memberCategoryId,
        ownerId: memberId,
      }),
    ]);
  });
});
