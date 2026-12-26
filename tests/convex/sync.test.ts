import assert from 'node:assert/strict';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConvexHttpClient } from 'convex/browser';
import type { FunctionReturnType } from 'convex/server';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import { financeTools } from '@finapp/mcp/tools/finance';
import {
  aggregateLocalAccountBalances,
  projectAccountBalance,
} from '../../packages/ui/src/finance/accountBalances';
import { buildHomeDashboard } from '../../packages/ui/src/home/model';
import {
  ACCOUNT_BALANCE_VERSION,
  INLINE_RECONCILIATION_TX_LIMIT,
  QUERY_INLINE_RECONCILIATION_BUDGET,
  computeAccountBalanceMinor,
} from '../../convex/accounts/balance';
import { BACKFILL_TX_PAGE_SIZE, backfillAccountBalances } from '../../convex/migrations';
import { detail as accountDetail, list as accountList } from '../../convex/accounts/queries';
import {
  bootstrapSection,
  bootstrapTransactions,
  groupTransactionRange,
  transactionRange,
} from '../../convex/sync/queries';
import schema from '../../convex/schema';
import {
  parseBackfillPageOutput,
  runAccountBalanceBackfill,
} from '../../scripts/backfill-account-balances.mjs';

const modules = import.meta.glob('../../convex/**/*.ts');
afterEach(() => vi.useRealTimers());

function accountsPage(result: FunctionReturnType<typeof api.sync.queries.bootstrapSection>) {
  assert(result.section === 'accounts', `Expected accounts bootstrap, got ${result.section}`);
  return result.page;
}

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

    const updated = (await authenticated.mutation(api.users.mutations.update, {
      avatarId: 'AV1',
      gender: 'male',
    })) as { avatarId?: string };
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

    if (bootstrap.section !== 'groupMemberships') {
      throw new Error(`Expected groupMemberships section, got ${bootstrap.section}`);
    }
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
      const [legacyList, synced, recomputed] = await Promise.all([
        authenticated.query(api.accounts.queries.list, {}),
        authenticated.query(api.sync.queries.bootstrapSection, {
          section: 'accounts',
          paginationOpts: { numItems: 50, cursor: null },
        }),
        t.run(async (ctx) => {
          const allAccounts = await ctx.db
            .query('accounts')
            .withIndex('by_owner', (q) => q.eq('ownerId', userId))
            .collect();
          return Promise.all(
            allAccounts.map(async (account) => ({
              id: account._id,
              balanceMinor: await computeAccountBalanceMinor(ctx, account),
            })),
          );
        }),
      ]);
      if (synced.section !== 'accounts') {
        throw new Error(`Expected accounts section, got ${synced.section}`);
      }
      const recomputedById = new Map(recomputed.map((a) => [a.id, a.balanceMinor]));
      const legacyById = new Map(legacyList.map((a) => [a.id, a.balanceMinor]));
      const activeSynced = synced.page.filter((a) => a.archivedAt === undefined);
      expect(activeSynced).toHaveLength(legacyList.length);
      for (const account of synced.page) {
        expect(account.balanceMinor).toBe(recomputedById.get(account._id));
      }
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

    // Excluding the wallet removes it from total but leaves its individual balance available.
    await authenticated.mutation(api.accounts.mutations.updateDetails, {
      accountId: walletId,
      name: 'Wallet',
      type: 'wallet',
      currency: 'INR',
      openingBalanceMinor: 2_000n,
      isIncludedInTotal: false,
    });
    const first = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'accounts',
      paginationOpts: { numItems: 2, cursor: null },
    });
    const last = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'accounts',
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    });
    assert(first.section === 'accounts' && last.section === 'accounts');
    expect(last.latestRevision).toBe(first.latestRevision);
    const accounts = [...first.page, ...last.page];
    const projected = accounts.map((account) => ({
      ...account,
      balanceMinor: projectAccountBalance(account, new Map()),
    }));
    const totals = aggregateLocalAccountBalances(projected);
    expect(totals).toEqual([{ currency: 'INR', amountMinor: 22_650n }]);
    expect(projected.find(({ _id }) => _id === walletId)?.balanceMinor).toBe(2_200n);
    const now = Date.now();
    expect(
      buildHomeDashboard({
        now,
        startAt: now - 1,
        endAt: now + 1,
        currency: 'INR',
        accounts,
        transactions: [],
        categories: [],
        groups: [],
        groupMembers: [],
        recurringRules: [],
        goals: [],
        goalContributions: [],
      }).balanceMinor,
    ).toBe(22_650n);

    const client = Object.assign(new ConvexHttpClient('https://test.convex.cloud'), {
      query: authenticated.query,
    });
    const tools = financeTools(client);
    const overview = tools.find(({ name }) => name === 'finapp.finance.overview');
    const list = tools.find(({ name }) => name === 'finapp.finance.accounts.list');
    assert(overview && list);
    expect(await overview.run({})).toHaveProperty('totals', [
      { currency: 'INR', balanceMinor: 22_650n },
    ]);
    expect(await list.run({})).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ id: walletId, balanceMinor: 2_200n, isIncludedInTotal: false }),
      ]),
    });
  });

  it('backfills balanceMinor idempotently and only publishes balance invalidations', async () => {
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

    // Before backfill runs, read surfaces must not trust Legacy B's stale balanceMinor (999_999n)
    const [preList, preDetailB, preSynced] = await Promise.all([
      authenticated.query(api.accounts.queries.list, {}),
      authenticated.query(api.accounts.queries.detail, { accountId: accB }),
      authenticated.query(api.sync.queries.bootstrapSection, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
    ]);
    expect(new Map(preList.map((a) => [a.id, a.balanceMinor]))).toEqual(
      new Map([
        [accA, 6_000n],
        [accB, 4_500n],
      ]),
    );
    expect(preDetailB?.balanceMinor).toBe(4_500n);
    expect(new Map(accountsPage(preSynced).map((a) => [a._id, a.balanceMinor]))).toEqual(
      new Map([
        [accA, 6_000n],
        [accB, 4_500n],
      ]),
    );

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
    expect(docA?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(docB?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(docA?.updatedAt).toBe(100);
    expect(docB?.updatedAt).toBe(100);
    expect(
      syncChanges.map(({ entityType, documentId, document, deletedAt }) => ({
        entityType,
        documentId,
        document,
        deletedAt,
      })),
    ).toEqual(
      [accA, accB].map((documentId) => ({
        entityType: 'accounts',
        documentId,
        document: undefined,
        deletedAt: undefined,
      })),
    );
    if (synced.section !== 'accounts') {
      throw new Error(`Expected accounts section, got ${synced.section}`);
    }
    expect(synced.latestRevision).toBe(2n);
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
    expect(await t.run((ctx) => ctx.db.query('syncChanges').collect())).toHaveLength(2);
  });

  it('preserves historical balances when unbackfilled legacy accounts are read or mutated before backfill', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const { accTx, accOpening, accTransferTarget, accArchivedSource } = await t.run(async (ctx) => {
      const txAccount = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Tx Account',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 10_000n,
        isIncludedInTotal: true,
        createdAt: 100,
        updatedAt: 100,
      });
      const openingAccount = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Opening Account',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 5_000n,
        isIncludedInTotal: true,
        createdAt: 101,
        updatedAt: 101,
      });
      const transferTarget = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Transfer Target',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 4_000n,
        isIncludedInTotal: true,
        createdAt: 102,
        updatedAt: 102,
      });
      const archivedSource = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Archived Source',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 8_000n,
        isIncludedInTotal: true,
        archivedAt: 500,
        trashedAt: 500,
        createdAt: 103,
        updatedAt: 500,
      });
      // Historical posted expense on txAccount: 10_000 - 2_000 = 8_000
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: txAccount,
        type: 'expense',
        amountMinor: 2_000n,
        currency: 'INR',
        title: 'Historical Expense',
        occurredAt: 200,
        status: 'posted',
        createdAt: 200,
        updatedAt: 200,
      });
      // Historical posted expense on openingAccount: 5_000 - 1_200 = 3_800
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: openingAccount,
        type: 'expense',
        amountMinor: 1_200n,
        currency: 'INR',
        title: 'Historical Opening Expense',
        occurredAt: 210,
        status: 'posted',
        createdAt: 210,
        updatedAt: 210,
      });
      // Historical posted transfer from archivedSource -> transferTarget:
      // transferTarget = 4_000 + 1_500 = 5_500
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: archivedSource,
        transferAccountId: String(transferTarget),
        type: 'transfer',
        amountMinor: 1_500n,
        currency: 'INR',
        title: 'Historical Incoming Transfer',
        occurredAt: 220,
        status: 'posted',
        createdAt: 220,
        updatedAt: 220,
      });
      return {
        accTx: txAccount,
        accOpening: openingAccount,
        accTransferTarget: transferTarget,
        accArchivedSource: archivedSource,
      };
    });

    // 1. Before any mutation or backfill, list, detail, and sync bootstrap all agree on true balances
    const [initialList, initialSynced, initialTxDetail] = await Promise.all([
      authenticated.query(api.accounts.queries.list, {}),
      authenticated.query(api.sync.queries.bootstrapSection, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
      authenticated.query(api.accounts.queries.detail, { accountId: accTx }),
    ]);
    expect(new Map(initialList.map((a) => [a.id, a.balanceMinor]))).toEqual(
      new Map([
        [accTx, 8_000n],
        [accOpening, 3_800n],
        [accTransferTarget, 5_500n],
      ]),
    );
    expect(new Map(accountsPage(initialSynced).map((a) => [a._id, a.balanceMinor]))).toEqual(
      new Map([
        [accTx, 8_000n],
        [accOpening, 3_800n],
        [accTransferTarget, 5_500n],
        [accArchivedSource, 6_500n],
      ]),
    );
    expect(initialTxDetail?.balanceMinor).toBe(8_000n);

    // 2. Creating a new expense on unbackfilled accTx preserves the historical -2_000 expense:
    // 10_000 - 2_000 - 1_000 = 7_000 (not 10_000 - 1_000 = 9_000)
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: accTx,
      type: 'expense',
      amountMinor: 1_000n,
      currency: 'INR',
      title: 'New Expense Before Backfill',
      occurredAt: 300,
      clientMutationId: 'legacy-tx-before-backfill',
    });
    const txDocAfter = await t.run((ctx) => ctx.db.get(accTx));
    expect(txDocAfter?.balanceMinor).toBe(7_000n);
    expect(txDocAfter?.updatedAt).toBe(100);

    // 3. Updating openingBalanceMinor on unbackfilled accOpening preserves the historical -1_200 expense:
    // 7_000 - 1_200 = 5_800 (not 7_000)
    await authenticated.mutation(api.accounts.mutations.updateDetails, {
      accountId: accOpening,
      name: 'Legacy Opening Account',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 7_000n,
      isIncludedInTotal: true,
      clientMutationId: 'legacy-opening-before-backfill',
    });
    const openingDocAfter = await t.run((ctx) => ctx.db.get(accOpening));
    expect(openingDocAfter?.balanceMinor).toBe(5_800n);

    // 4. Purging archivedSource deletes its live transfer into unbackfilled accTransferTarget:
    // accTransferTarget must drop from 5_500 to 4_000 (not double-count the deleted transfer)
    vi.useFakeTimers();
    await authenticated.mutation(api.trash.purge, {
      kind: 'account',
      id: String(accArchivedSource),
    });
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
    const targetDocAfter = await t.run((ctx) => ctx.db.get(accTransferTarget));
    expect(targetDocAfter?.balanceMinor).toBe(4_000n);

    // 5. All read surfaces agree and backfillAccountBalances sees 0 drift
    const [finalList, finalSynced, backfillResult] = await Promise.all([
      authenticated.query(api.accounts.queries.list, {}),
      authenticated.query(api.sync.queries.bootstrapSection, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
      t.mutation(internal.migrations.backfillAccountBalances, { cursor: null }),
    ]);
    expect(new Map(finalList.map((a) => [a.id, a.balanceMinor]))).toEqual(
      new Map([
        [accTx, 7_000n],
        [accOpening, 5_800n],
        [accTransferTarget, 4_000n],
      ]),
    );
    expect(new Map(accountsPage(finalSynced).map((a) => [a._id, a.balanceMinor]))).toEqual(
      new Map([
        [accTx, 7_000n],
        [accOpening, 5_800n],
        [accTransferTarget, 4_000n],
      ]),
    );
    expect(backfillResult.updated).toBe(0);
    expect(backfillResult.skipped).toBe(3);
    expect(backfillResult.done).toBe(true);
  });

  it('reconciles already-populated stale legacy balances on read, write, and backfill without losing posted history', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const { accStaleTx, accStaleOpening, accStaleTarget, accStaleExact, accArchivedSource } =
      await t.run(async (ctx) => {
        // Legacy account with stale balanceMinor (9_500n) that omitted an earlier -2_000n expense
        const staleTx = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Stale Legacy Tx',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 10_000n,
          balanceMinor: 9_500n,
          isIncludedInTotal: true,
          createdAt: 100,
          updatedAt: 100,
        });
        // Legacy account with stale balanceMinor equal to openingBalanceMinor, omitting -1_200n expense
        const staleOpening = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Stale Legacy Opening',
          type: 'cash',
          currency: 'INR',
          openingBalanceMinor: 5_000n,
          balanceMinor: 5_000n,
          isIncludedInTotal: true,
          createdAt: 101,
          updatedAt: 101,
        });
        // Legacy account with stale balanceMinor omitting +1_500n incoming transfer
        const staleTarget = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Stale Legacy Target',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 4_000n,
          balanceMinor: 4_000n,
          isIncludedInTotal: true,
          createdAt: 102,
          updatedAt: 102,
        });
        // Legacy account whose balanceMinor happens to match true balance, but lacks balanceVersion
        const staleExact = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Legacy Exact Value',
          type: 'wallet',
          currency: 'INR',
          openingBalanceMinor: 3_000n,
          balanceMinor: 2_500n,
          isIncludedInTotal: true,
          createdAt: 103,
          updatedAt: 103,
        });
        const archivedSource = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Legacy Archived Source',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 8_000n,
          balanceMinor: 8_000n,
          isIncludedInTotal: true,
          archivedAt: 500,
          trashedAt: 500,
          createdAt: 104,
          updatedAt: 500,
        });
        // Earlier posted expense omitted from staleTx's cached balanceMinor: 10_000 - 2_000 - 500 = 7_500
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: staleTx,
          type: 'expense',
          amountMinor: 2_000n,
          currency: 'INR',
          title: 'Omitted Historical Expense',
          occurredAt: 180,
          status: 'posted',
          createdAt: 180,
          updatedAt: 180,
        });
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: staleTx,
          type: 'expense',
          amountMinor: 500n,
          currency: 'INR',
          title: 'Later Legacy Expense',
          occurredAt: 200,
          status: 'posted',
          createdAt: 200,
          updatedAt: 200,
        });
        // Historical expense on staleOpening: 5_000 - 1_200 = 3_800
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: staleOpening,
          type: 'expense',
          amountMinor: 1_200n,
          currency: 'INR',
          title: 'Omitted Opening Expense',
          occurredAt: 210,
          status: 'posted',
          createdAt: 210,
          updatedAt: 210,
        });
        // Historical transfer from archivedSource -> staleTarget: 4_000 + 1_500 = 5_500
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: archivedSource,
          transferAccountId: String(staleTarget),
          type: 'transfer',
          amountMinor: 1_500n,
          currency: 'INR',
          title: 'Omitted Incoming Transfer',
          occurredAt: 220,
          status: 'posted',
          createdAt: 220,
          updatedAt: 220,
        });
        // Historical expense on staleExact: 3_000 - 500 = 2_500
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: staleExact,
          type: 'expense',
          amountMinor: 500n,
          currency: 'INR',
          title: 'Exact Legacy Expense',
          occurredAt: 230,
          status: 'posted',
          createdAt: 230,
          updatedAt: 230,
        });
        return {
          accStaleTx: staleTx,
          accStaleOpening: staleOpening,
          accStaleTarget: staleTarget,
          accStaleExact: staleExact,
          accArchivedSource: archivedSource,
        };
      });

    // 1. Before any mutation or backfill, list, detail, and sync bootstrap ignore stale legacy values
    const [initialList, initialSynced, initialTxDetail] = await Promise.all([
      authenticated.query(api.accounts.queries.list, {}),
      authenticated.query(api.sync.queries.bootstrapSection, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
      authenticated.query(api.accounts.queries.detail, { accountId: accStaleTx }),
    ]);
    expect(new Map(initialList.map((a) => [a.id, a.balanceMinor]))).toEqual(
      new Map([
        [accStaleTx, 7_500n],
        [accStaleOpening, 3_800n],
        [accStaleTarget, 5_500n],
        [accStaleExact, 2_500n],
      ]),
    );
    expect(new Map(accountsPage(initialSynced).map((a) => [a._id, a.balanceMinor]))).toEqual(
      new Map([
        [accStaleTx, 7_500n],
        [accStaleOpening, 3_800n],
        [accStaleTarget, 5_500n],
        [accStaleExact, 2_500n],
        [accArchivedSource, 6_500n],
      ]),
    );
    expect(initialTxDetail?.balanceMinor).toBe(7_500n);

    // 2. New expense on staleTx reconciles from full history: 10_000 - 2_000 - 500 - 1_000 = 6_500
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: accStaleTx,
      type: 'expense',
      amountMinor: 1_000n,
      currency: 'INR',
      title: 'Post-Fix Expense',
      occurredAt: 300,
      clientMutationId: 'stale-legacy-tx',
    });
    const staleTxAfter = await t.run((ctx) => ctx.db.get(accStaleTx));
    expect(staleTxAfter?.balanceMinor).toBe(6_500n);
    expect(staleTxAfter?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(staleTxAfter?.updatedAt).toBe(100);

    // 3. Updating openingBalanceMinor on staleOpening reconciles from full history: 7_000 - 1_200 = 5_800
    await authenticated.mutation(api.accounts.mutations.updateDetails, {
      accountId: accStaleOpening,
      name: 'Stale Legacy Opening',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 7_000n,
      isIncludedInTotal: true,
      clientMutationId: 'stale-legacy-opening',
    });
    const staleOpeningAfter = await t.run((ctx) => ctx.db.get(accStaleOpening));
    expect(staleOpeningAfter?.balanceMinor).toBe(5_800n);
    expect(staleOpeningAfter?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);

    // 4. Purging archivedSource reconciles staleTarget to 4_000n (not stale 4_000n - 1_500n = 2_500n)
    vi.useFakeTimers();
    await authenticated.mutation(api.trash.purge, {
      kind: 'account',
      id: String(accArchivedSource),
    });
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
    const staleTargetAfter = await t.run((ctx) => ctx.db.get(accStaleTarget));
    expect(staleTargetAfter?.balanceMinor).toBe(4_000n);
    expect(staleTargetAfter?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);

    // 5. Backfill stamps balanceVersion on the untouched legacy account (staleExact) and skips the 3 reconciled ones
    const firstBackfill = await t.mutation(internal.migrations.backfillAccountBalances, {
      cursor: null,
    });
    expect(firstBackfill.updated).toBe(1);
    expect(firstBackfill.skipped).toBe(3);
    expect(firstBackfill.done).toBe(true);

    const staleExactAfter = await t.run((ctx) => ctx.db.get(accStaleExact));
    expect(staleExactAfter?.balanceMinor).toBe(2_500n);
    expect(staleExactAfter?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);

    const secondBackfill = await t.mutation(internal.migrations.backfillAccountBalances, {
      cursor: null,
    });
    expect(secondBackfill.updated).toBe(0);
    expect(secondBackfill.skipped).toBe(4);
    expect(secondBackfill.done).toBe(true);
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
            balanceVersion: ACCOUNT_BALANCE_VERSION,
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

  it('keeps accounts.queries.list O(accounts) and accounts.queries.detail capped at <= 102 document reads at 5,000 transactions', async () => {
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
            balanceMinor: 100_000n + BigInt(i) * 1_000n,
            balanceVersion: ACCOUNT_BALANCE_VERSION,
            isIncludedInTotal: true,
            createdAt: 100 + i,
            updatedAt: 100 + i,
          }),
        );
      }
      await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Archived Account',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 50_000n,
        balanceMinor: 50_000n,
        balanceVersion: ACCOUNT_BALANCE_VERSION,
        isIncludedInTotal: true,
        archivedAt: 500,
        createdAt: 200,
        updatedAt: 200,
      });
      for (let i = 0; i < 5_000; i += 1) {
        const isIncomingTransfer = i % 5 === 1;
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: ids[i % ids.length]!,
          ...(isIncomingTransfer ? { transferAccountId: String(ids[0]!) } : {}),
          type: isIncomingTransfer ? 'transfer' : 'expense',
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

    const measureReads = async <T>(
      runHandler: (instrumentedCtx: unknown) => Promise<T>,
    ): Promise<{ result: T; readsByTable: Map<string, number>; totalReads: number }> => {
      const readsByTable = new Map<string, number>();
      const bump = (table: string, count: number) =>
        readsByTable.set(table, (readsByTable.get(table) ?? 0) + count);

      const result = await t.run(async (ctx) => {
        const wrapQuery = (table: string, q: unknown): unknown =>
          new Proxy(q as object, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver);
              if (typeof value !== 'function') return value;
              if (prop === 'collect' || prop === 'take') {
                return async (...args: unknown[]) => {
                  const rows = (await value.apply(target, args)) as unknown[];
                  bump(table, rows.length);
                  return rows;
                };
              }
              if (prop === 'paginate') {
                return async (...args: unknown[]) => {
                  const pageResult = (await value.apply(target, args)) as { page: unknown[] };
                  bump(table, pageResult.page.length);
                  return pageResult;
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

        return runHandler(instrumentedCtx);
      });

      const totalReads = [...readsByTable.values()].reduce((sum, n) => sum + n, 0);
      return { result, readsByTable, totalReads };
    };

    const listHandler = (
      accountList as unknown as {
        _handler: (
          c: unknown,
          args: Record<string, never>,
        ) => Promise<Array<{ id: string; balanceMinor: bigint }>>;
      }
    )._handler;
    const listMeasurement = await measureReads((c) => listHandler(c, {}));
    expect(listMeasurement.result).toHaveLength(accountIds.length);
    expect(listMeasurement.readsByTable.get('transactions') ?? 0).toBe(0);
    expect(listMeasurement.readsByTable.get('accounts')).toBe(accountIds.length);
    expect(listMeasurement.totalReads).toBe(1 + accountIds.length);

    const detailHandler = (
      accountDetail as unknown as {
        _handler: (
          c: unknown,
          args: { accountId: (typeof accountIds)[number] },
        ) => Promise<{ balanceMinor: bigint; transactions: Array<{ _id: string }> } | null>;
      }
    )._handler;
    const detailMeasurement = await measureReads((c) =>
      detailHandler(c, { accountId: accountIds[0]! }),
    );
    expect(detailMeasurement.result).not.toBeNull();
    expect(detailMeasurement.result!.balanceMinor).toBe(100_000n);
    expect(detailMeasurement.result!.transactions).toHaveLength(50);
    expect(detailMeasurement.readsByTable.get('accounts') ?? 0).toBe(0);
    expect(detailMeasurement.readsByTable.get('transactions')).toBeLessThanOrEqual(100);
    expect(detailMeasurement.totalReads).toBeLessThanOrEqual(102);
  });

  it('preserves unaffected reads with typed pending_migration state on actual pre-deploy oversized accounts and converges via rollout backfill', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const { accLargeStale, accLargeUnset, accSmall, accReconciledSource } = await t.run(
      async (ctx) => {
        // Actual pre-deploy state A: oversized account with stale populated balanceMinor (from pre-deploy nextAccountBalance) and no balanceVersion
        const largeStale = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Pre-Deploy Oversized Stale Account',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 500_000n,
          balanceMinor: 499_900n,
          isIncludedInTotal: true,
          createdAt: 100,
          updatedAt: 100,
        });
        // Actual pre-deploy state B: oversized account with unset balanceMinor and no balanceVersion
        const largeUnset = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Pre-Deploy Oversized Unset Account',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 300_000n,
          isIncludedInTotal: true,
          createdAt: 101,
          updatedAt: 101,
        });
        const small = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Small Legacy Account',
          type: 'cash',
          currency: 'INR',
          openingBalanceMinor: 10_000n,
          balanceMinor: 5_000n,
          isIncludedInTotal: true,
          createdAt: 102,
          updatedAt: 102,
        });
        const reconciledSource = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Reconciled Transfer Source',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 1_000_000n,
          balanceMinor: 985_000n,
          balanceVersion: ACCOUNT_BALANCE_VERSION,
          isIncludedInTotal: true,
          createdAt: 103,
          updatedAt: 103,
        });
        // 600 posted expenses on accLargeStale (-60_000n)
        for (let i = 0; i < 600; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: largeStale,
            type: 'expense',
            amountMinor: 100n,
            currency: 'INR',
            title: `Large Stale Expense ${i}`,
            occurredAt: 1_000 + i,
            status: 'posted',
            createdAt: 1_000 + i,
            updatedAt: 1_000 + i,
          });
        }
        // 300 posted incoming transfers into accLargeStale (+15_000n -> ground truth 455_000n)
        for (let i = 0; i < 300; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: reconciledSource,
            transferAccountId: String(largeStale),
            type: 'transfer',
            amountMinor: 50n,
            currency: 'INR',
            title: `Large Stale Transfer ${i}`,
            occurredAt: 2_000 + i,
            status: 'posted',
            createdAt: 2_000 + i,
            updatedAt: 2_000 + i,
          });
        }
        // 550 posted expenses on accLargeUnset (-55_000n -> ground truth 245_000n)
        for (let i = 0; i < 550; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: largeUnset,
            type: 'expense',
            amountMinor: 100n,
            currency: 'INR',
            title: `Large Unset Expense ${i}`,
            occurredAt: 5_000 + i,
            status: 'posted',
            createdAt: 5_000 + i,
            updatedAt: 5_000 + i,
          });
        }
        // Pending and deleted rows on accLargeStale must be ignored
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: largeStale,
          type: 'expense',
          amountMinor: 9_999n,
          currency: 'INR',
          title: 'Pending Ignored',
          occurredAt: 3_000,
          status: 'pending',
          createdAt: 3_000,
          updatedAt: 3_000,
        });
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: largeStale,
          type: 'expense',
          amountMinor: 8_888n,
          currency: 'INR',
          title: 'Deleted Ignored',
          occurredAt: 3_001,
          status: 'posted',
          deletedAt: 3_002,
          createdAt: 3_001,
          updatedAt: 3_002,
        });
        // 2 posted expenses on accSmall (-2_000n -> ground truth 8_000n)
        for (let i = 0; i < 2; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: small,
            type: 'expense',
            amountMinor: 1_000n,
            currency: 'INR',
            title: `Small Expense ${i}`,
            occurredAt: 4_000 + i,
            status: 'posted',
            createdAt: 4_000 + i,
            updatedAt: 4_000 + i,
          });
        }
        return {
          accLargeStale: largeStale,
          accLargeUnset: largeUnset,
          accSmall: small,
          accReconciledSource: reconciledSource,
        };
      },
    );

    const measure = async <T>(
      runHandler: (instrumentedCtx: unknown) => Promise<T>,
    ): Promise<{
      result: T;
      readsByTable: Map<string, number>;
      collectsByTable: Map<string, number>;
      paginateCalls: number;
    }> => {
      const readsByTable = new Map<string, number>();
      const collectsByTable = new Map<string, number>();
      let paginateCalls = 0;
      const bump = (map: Map<string, number>, key: string, count: number) =>
        map.set(key, (map.get(key) ?? 0) + count);

      const result = await t.run(async (ctx) => {
        const wrapQuery = (table: string, q: unknown): unknown =>
          new Proxy(q as object, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver);
              if (typeof value !== 'function') return value;
              if (prop === 'collect') {
                return async (...args: unknown[]) => {
                  const rows = (await value.apply(target, args)) as unknown[];
                  bump(collectsByTable, table, 1);
                  bump(readsByTable, table, rows.length);
                  return rows;
                };
              }
              if (prop === 'take') {
                return async (...args: unknown[]) => {
                  const rows = (await value.apply(target, args)) as unknown[];
                  bump(readsByTable, table, rows.length);
                  return rows;
                };
              }
              if (prop === 'paginate') {
                return async (...args: unknown[]) => {
                  paginateCalls += 1;
                  const pageResult = (await value.apply(target, args)) as { page: unknown[] };
                  bump(readsByTable, table, pageResult.page.length);
                  return pageResult;
                };
              }
              if (prop === 'unique' || prop === 'first') {
                return async (...args: unknown[]) => {
                  const row = await value.apply(target, args);
                  if (row !== null) bump(readsByTable, table, 1);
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
                if (row !== null) bump(readsByTable, '_get', 1);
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

        return runHandler(instrumentedCtx);
      });

      return { result, readsByTable, collectsByTable, paginateCalls };
    };

    const listHandler = (
      accountList as unknown as {
        _handler: (
          c: unknown,
          args: Record<string, never>,
        ) => Promise<
          Array<{
            id: string;
            balanceMinor?: bigint;
            balanceStatus: 'ready' | 'pending_migration';
          }>
        >;
      }
    )._handler;
    const detailHandler = (
      accountDetail as unknown as {
        _handler: (
          c: unknown,
          args: { accountId: typeof accLargeStale },
        ) => Promise<{
          account: { balanceMinor?: bigint };
          balanceMinor?: bigint;
          balanceStatus: 'ready' | 'pending_migration';
          transactions: Array<{ _id: string }>;
        } | null>;
      }
    )._handler;
    const bootstrapHandler = (
      bootstrapSection as unknown as {
        _handler: (
          c: unknown,
          args: {
            section: 'accounts';
            paginationOpts: { numItems: number; cursor: string | null };
          },
        ) => Promise<{
          page: Array<{
            _id: string;
            balanceMinor?: bigint;
            balanceStatus: 'ready' | 'pending_migration';
          }>;
        }>;
      }
    )._handler;
    const backfillHandler = (
      backfillAccountBalances as unknown as {
        _handler: (
          c: unknown,
          args: { cursor: string | null },
        ) => Promise<{ cursor: string | null; done: boolean; updated: number; skipped: number }>;
      }
    )._handler;

    // 1. Before backfill runs, read-only paths NEVER block unaffected accounts and NEVER serve
    //    stale/opening totals for oversized pre-deploy accounts: they surface typed
    //    `balanceStatus: 'pending_migration'` with `balanceMinor: undefined` while staying strictly bounded.
    const preList = await measure((c) => listHandler(c, {}));
    expect(preList.collectsByTable.get('transactions') ?? 0).toBe(0);
    expect(preList.readsByTable.get('transactions') ?? 0).toBeLessThanOrEqual(
      QUERY_INLINE_RECONCILIATION_BUDGET + 2,
    );
    const preListById = new Map(preList.result.map((a) => [a.id, a]));
    expect(preListById.get(accLargeStale)?.balanceStatus).toBe('pending_migration');
    expect(preListById.get(accLargeStale)?.balanceMinor).toBeUndefined();
    expect(preListById.get(accLargeUnset)?.balanceStatus).toBe('pending_migration');
    expect(preListById.get(accLargeUnset)?.balanceMinor).toBeUndefined();
    expect(preListById.get(accSmall)?.balanceStatus).toBe('ready');
    expect(preListById.get(accSmall)?.balanceMinor).toBe(8_000n);
    expect(preListById.get(accReconciledSource)?.balanceStatus).toBe('ready');
    expect(preListById.get(accReconciledSource)?.balanceMinor).toBe(985_000n);

    // Detail for oversized pre-deploy stale account strips stale DB balanceMinor, surfaces
    // pending_migration, and still returns bounded 50 recent posted transactions.
    const preDetail = await measure((c) => detailHandler(c, { accountId: accLargeStale }));
    expect(preDetail.collectsByTable.get('transactions') ?? 0).toBe(0);
    expect(preDetail.readsByTable.get('transactions') ?? 0).toBeLessThanOrEqual(
      INLINE_RECONCILIATION_TX_LIMIT + 101,
    );
    expect(preDetail.result?.balanceStatus).toBe('pending_migration');
    expect(preDetail.result?.balanceMinor).toBeUndefined();
    expect(preDetail.result?.account.balanceMinor).toBeUndefined();
    expect(preDetail.result?.transactions).toHaveLength(50);

    // Sync bootstrap succeeds, preserves unaffected accounts, and strips stale balanceMinor on pending accounts.
    const preBootstrap = await measure((c) =>
      bootstrapHandler(c, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
    );
    expect(preBootstrap.collectsByTable.get('transactions') ?? 0).toBe(0);
    expect(preBootstrap.readsByTable.get('transactions') ?? 0).toBeLessThanOrEqual(
      QUERY_INLINE_RECONCILIATION_BUDGET + 2,
    );
    const preBootstrapById = new Map(preBootstrap.result.page.map((a) => [a._id, a]));
    expect(preBootstrapById.get(accLargeStale)?.balanceStatus).toBe('pending_migration');
    expect(preBootstrapById.get(accLargeStale)?.balanceMinor).toBeUndefined();
    expect(preBootstrapById.get(accLargeUnset)?.balanceStatus).toBe('pending_migration');
    expect(preBootstrapById.get(accLargeUnset)?.balanceMinor).toBeUndefined();
    expect(preBootstrapById.get(accSmall)?.balanceStatus).toBe('ready');
    expect(preBootstrapById.get(accSmall)?.balanceMinor).toBe(8_000n);
    expect(preBootstrapById.get(accReconciledSource)?.balanceStatus).toBe('ready');
    expect(preBootstrapById.get(accReconciledSource)?.balanceMinor).toBe(985_000n);

    // Small unmigrated and reconciled accounts remain readable via accounts.queries.detail
    const smallDetail = await measure((c) => detailHandler(c, { accountId: accSmall }));
    expect(smallDetail.result?.balanceStatus).toBe('ready');
    expect(smallDetail.result?.balanceMinor).toBe(8_000n);
    const reconciledDetail = await measure((c) =>
      detailHandler(c, { accountId: accReconciledSource }),
    );
    expect(reconciledDetail.result?.balanceStatus).toBe('ready');
    expect(reconciledDetail.result?.balanceMinor).toBe(985_000n);

    // MCP finapp.finance.overview suppresses incomplete INR total while oversized accounts are
    // pending_migration and labels the ready accounts' sum as knownSubtotalMinor.
    const client = Object.assign(new ConvexHttpClient('https://test.convex.cloud'), {
      query: authenticated.query,
    });
    const overviewTool = financeTools(client).find(
      (tool) => tool.name === 'finapp.finance.overview',
    );
    assert(overviewTool, 'Expected the MCP finance overview tool');
    const preOverview = await overviewTool.run({});
    expect(preOverview).toHaveProperty('totals', []);
    expect(preOverview).toHaveProperty('incompleteTotals', [
      {
        currency: 'INR',
        status: 'pending_migration',
        readyAccountCount: 2,
        pendingAccountCount: 2,
        knownSubtotalMinor: 8_000n + 985_000n,
      },
    ]);

    // 2. Rollout runner (`runAccountBalanceBackfill`) drives bounded `backfillAccountBalances`
    //    across multiple pages with <= BACKFILL_TX_PAGE_SIZE + 1 tx reads and <= 1 paginate() per step.
    const rolloutSummary = await runAccountBalanceBackfill(async ({ cursor }) => {
      const step = await measure((c) => backfillHandler(c, { cursor }));
      expect(step.collectsByTable.get('transactions') ?? 0).toBe(0);
      expect(step.paginateCalls).toBeLessThanOrEqual(1);
      expect(step.readsByTable.get('transactions') ?? 0).toBeLessThanOrEqual(
        BACKFILL_TX_PAGE_SIZE + 1,
      );
      return step.result;
    });

    expect(rolloutSummary.steps).toBeGreaterThan(4);
    expect(rolloutSummary.updated).toBe(3);
    expect(rolloutSummary.skipped).toBe(1);

    // 3. Verify exact balances, metadata unchanged, and constant-cost post-migration balance reads.
    const [largeStaleDoc, largeUnsetDoc, smallDoc, syncChanges] = await Promise.all([
      t.run((ctx) => ctx.db.get(accLargeStale)),
      t.run((ctx) => ctx.db.get(accLargeUnset)),
      t.run((ctx) => ctx.db.get(accSmall)),
      t.run((ctx) => ctx.db.query('syncChanges').collect()),
    ]);
    // 500_000 - 600*100 + 300*50 = 455_000
    expect(largeStaleDoc?.balanceMinor).toBe(455_000n);
    expect(largeStaleDoc?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(largeStaleDoc?.balanceReconcileGeneration).toBeUndefined();
    expect(largeStaleDoc?.updatedAt).toBe(100);
    // 300_000 - 550*100 = 245_000
    expect(largeUnsetDoc?.balanceMinor).toBe(245_000n);
    expect(largeUnsetDoc?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(largeUnsetDoc?.balanceReconcileGeneration).toBeUndefined();
    expect(largeUnsetDoc?.updatedAt).toBe(101);
    expect(smallDoc?.balanceMinor).toBe(8_000n);
    expect(smallDoc?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(new Set(syncChanges.map((change) => change.documentId))).toEqual(
      new Set([accLargeStale, accLargeUnset, accSmall]),
    );
    expect(
      syncChanges.every((change) => change.entityType === 'accounts' && !change.document),
    ).toBe(true);

    const postList = await measure((c) => listHandler(c, {}));
    expect(postList.readsByTable.get('transactions') ?? 0).toBe(0);
    expect(
      new Map(postList.result.map((a) => [a.id, [a.balanceStatus, a.balanceMinor] as const])),
    ).toEqual(
      new Map([
        [accLargeStale, ['ready', 455_000n] as const],
        [accLargeUnset, ['ready', 245_000n] as const],
        [accSmall, ['ready', 8_000n] as const],
        [accReconciledSource, ['ready', 985_000n] as const],
      ]),
    );

    const postDetail = await measure((c) => detailHandler(c, { accountId: accLargeStale }));
    expect(postDetail.result?.balanceStatus).toBe('ready');
    expect(postDetail.result?.balanceMinor).toBe(455_000n);
    expect(postDetail.readsByTable.get('transactions') ?? 0).toBeLessThanOrEqual(100);

    // After rollout backfill completes, finapp.finance.overview restores the full INR total
    // and clears incompleteTotals.
    const postOverview = await overviewTool.run({});
    expect(postOverview).toHaveProperty('totals', [
      { currency: 'INR', balanceMinor: 455_000n + 245_000n + 8_000n + 985_000n },
    ]);
    expect(postOverview).toHaveProperty('incompleteTotals', []);

    const postBootstrap = await measure((c) =>
      bootstrapHandler(c, {
        section: 'accounts',
        paginationOpts: { numItems: 20, cursor: null },
      }),
    );
    expect(postBootstrap.readsByTable.get('transactions') ?? 0).toBe(0);
    expect(
      new Map(
        postBootstrap.result.page.map((a) => [a._id, [a.balanceStatus, a.balanceMinor] as const]),
      ),
    ).toEqual(
      new Map([
        [accLargeStale, ['ready', 455_000n] as const],
        [accLargeUnset, ['ready', 245_000n] as const],
        [accSmall, ['ready', 8_000n] as const],
        [accReconciledSource, ['ready', 985_000n] as const],
      ]),
    );

    // 4. Re-running rollout backfill skips all accounts in 1 step with 0 transaction reads
    const rerun = await runAccountBalanceBackfill(async ({ cursor }) => {
      const step = await measure((c) => backfillHandler(c, { cursor }));
      expect(step.readsByTable.get('transactions') ?? 0).toBe(0);
      return step.result;
    });
    expect(rerun).toEqual({ steps: 1, updated: 0, skipped: 4 });
  });

  it('preserves unaffected accounts and surfaces pending_migration when multiple legacy accounts exhaust the shared query budget', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const { accountIds, reconciledId } = await t.run(async (ctx) => {
      const ids = [];
      // 5 unmigrated accounts x 450 expenses = 2,250 (> QUERY_INLINE_RECONCILIATION_BUDGET = 2,000),
      // while each individual account is <= INLINE_RECONCILIATION_TX_LIMIT (500).
      for (let a = 0; a < 5; a += 1) {
        const id = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: `Medium Legacy ${a}`,
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 100_000n,
          balanceMinor: 99_900n, // stale pre-deploy balanceMinor must never be returned
          isIncludedInTotal: true,
          createdAt: 100 + a,
          updatedAt: 100 + a,
        });
        for (let i = 0; i < 450; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: id,
            type: 'expense',
            amountMinor: 100n,
            currency: 'INR',
            title: `Budget Tx ${a}-${i}`,
            occurredAt: 1_000 + a * 1_000 + i,
            status: 'posted',
            createdAt: 1_000 + i,
            updatedAt: 1_000 + i,
          });
        }
        ids.push(id);
      }
      // Reconciled 6th account after the 5 legacy accounts still resolves in O(1) even after budget exhaustion
      const reconciled = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Already Reconciled',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 25_000n,
        balanceMinor: 25_000n,
        balanceVersion: ACCOUNT_BALANCE_VERSION,
        isIncludedInTotal: true,
        createdAt: 200,
        updatedAt: 200,
      });
      return { accountIds: ids, reconciledId: reconciled };
    });

    expect(QUERY_INLINE_RECONCILIATION_BUDGET).toBe(2_000);

    const listBefore = await authenticated.query(api.accounts.queries.list, {});
    expect(listBefore).toHaveLength(6);
    const listBeforeById = new Map(listBefore.map((a) => [a.id, a]));
    for (let a = 0; a < 4; a += 1) {
      expect(listBeforeById.get(accountIds[a]!)?.balanceStatus).toBe('ready');
      expect(listBeforeById.get(accountIds[a]!)?.balanceMinor).toBe(55_000n);
    }
    expect(listBeforeById.get(accountIds[4]!)?.balanceStatus).toBe('pending_migration');
    expect(listBeforeById.get(accountIds[4]!)?.balanceMinor).toBeUndefined();
    expect(listBeforeById.get(reconciledId)?.balanceStatus).toBe('ready');
    expect(listBeforeById.get(reconciledId)?.balanceMinor).toBe(25_000n);

    const bootstrapBefore = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'accounts',
      paginationOpts: { numItems: 20, cursor: null },
    });
    const beforePage = accountsPage(bootstrapBefore);
    expect(beforePage).toHaveLength(6);
    const bootstrapBeforeById = new Map(beforePage.map((a) => [a._id, a]));
    for (let a = 0; a < 4; a += 1) {
      expect(bootstrapBeforeById.get(accountIds[a]!)?.balanceStatus).toBe('ready');
      expect(bootstrapBeforeById.get(accountIds[a]!)?.balanceMinor).toBe(55_000n);
    }
    expect(bootstrapBeforeById.get(accountIds[4]!)?.balanceStatus).toBe('pending_migration');
    expect(bootstrapBeforeById.get(accountIds[4]!)?.balanceMinor).toBeUndefined();
    expect(bootstrapBeforeById.get(reconciledId)?.balanceStatus).toBe('ready');
    expect(bootstrapBeforeById.get(reconciledId)?.balanceMinor).toBe(25_000n);

    // Individual account detail still succeeds within INLINE_RECONCILIATION_TX_LIMIT (450 <= 500)
    const detail = await authenticated.query(api.accounts.queries.detail, {
      accountId: accountIds[4]!,
    });
    expect(detail?.balanceStatus).toBe('ready');
    expect(detail?.balanceMinor).toBe(55_000n);

    // After bounded migration completes via rollout runner, all accounts report ready with exact balances
    await runAccountBalanceBackfill(({ cursor }) =>
      t.mutation(internal.migrations.backfillAccountBalances, { cursor }),
    );

    const listAfter = await authenticated.query(api.accounts.queries.list, {});
    expect(listAfter).toHaveLength(6);
    for (const id of accountIds) {
      const item = listAfter.find((a) => a.id === id);
      expect(item?.balanceStatus).toBe('ready');
      expect(item?.balanceMinor).toBe(55_000n);
    }
    const bootstrapAfter = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'accounts',
      paginationOpts: { numItems: 20, cursor: null },
    });
    const afterPage = accountsPage(bootstrapAfter);
    expect(afterPage).toHaveLength(6);
    for (const id of accountIds) {
      const item = afterPage.find((a) => a._id === id);
      expect(item?.balanceStatus).toBe('ready');
      expect(item?.balanceMinor).toBe(55_000n);
    }
  });

  it('validates rollout runner parsing and safety guards in scripts/backfill-account-balances.mjs', async () => {
    expect(
      parseBackfillPageOutput('{"cursor":"c1","done":false,"updated":1,"skipped":0}\n'),
    ).toEqual({ cursor: 'c1', done: false, updated: 1, skipped: 0 });
    expect(
      parseBackfillPageOutput(
        'Convex log line\n{"cursor":null,"done":true,"updated":0,"skipped":2}\n',
      ),
    ).toEqual({ cursor: null, done: true, updated: 0, skipped: 2 });
    expect(() => parseBackfillPageOutput('')).toThrow('EMPTY_BACKFILL_OUTPUT');

    await expect(
      runAccountBalanceBackfill(async () => ({
        cursor: 'repeat-cursor',
        done: false,
        updated: 0,
        skipped: 0,
      })),
    ).rejects.toThrow('BACKFILL_CURSOR_LOOP');

    await expect(
      runAccountBalanceBackfill(async () => ({
        cursor: null,
        done: false,
        updated: 0,
        skipped: 0,
      })),
    ).rejects.toThrow('BACKFILL_MISSING_CURSOR');

    let counter = 0;
    await expect(
      runAccountBalanceBackfill(
        async () => {
          counter += 1;
          return { cursor: `c-${counter}`, done: false, updated: 0, skipped: 0 };
        },
        { maxSteps: 2 },
      ),
    ).rejects.toThrow('BACKFILL_MAX_STEPS_EXCEEDED:2');
  });

  it('schedules bounded background reconciliation on writes to large legacy accounts and converges safely under concurrent edits', async () => {
    const { t, userId, authenticated } = await makeAuthenticatedUser();
    const accLarge = await t.run(async (ctx) => {
      const id = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Large Write Legacy Account',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 200_000n,
        balanceMinor: 199_000n,
        isIncludedInTotal: true,
        createdAt: 100,
        updatedAt: 100,
      });
      // 600 posted expenses (-60_000n) so inline reconciliation limit (500) is exceeded
      for (let i = 0; i < 600; i += 1) {
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: id,
          type: 'expense',
          amountMinor: 100n,
          currency: 'INR',
          title: `Historical Large Expense ${i}`,
          occurredAt: 1_000 + i,
          status: 'posted',
          createdAt: 1_000 + i,
          updatedAt: 1_000 + i,
        });
      }
      return id;
    });

    vi.useFakeTimers();

    // 1. New expense exceeds inline limit -> bumps generation, keeps balanceVersion unset, schedules paged reconciliation
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: accLarge,
      type: 'expense',
      amountMinor: 1_000n,
      currency: 'INR',
      title: 'Live Expense On Large Legacy',
      occurredAt: 5_000,
      clientMutationId: 'large-legacy-create-tx',
    });
    const afterCreate = await t.run((ctx) => ctx.db.get(accLarge));
    expect(afterCreate?.balanceVersion).toBeUndefined();
    expect(afterCreate?.balanceReconcileGeneration).toBe(1);
    expect(afterCreate?.balanceMinor).toBe(198_000n);

    // 2. Concurrent openingBalanceMinor edit before scheduled reconciliation completes supersedes generation 1 -> 2
    await authenticated.mutation(api.accounts.mutations.updateDetails, {
      accountId: accLarge,
      name: 'Large Write Legacy Account',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 250_000n,
      isIncludedInTotal: true,
      clientMutationId: 'large-legacy-update-opening',
    });
    const afterOpeningEdit = await t.run((ctx) => ctx.db.get(accLarge));
    expect(afterOpeningEdit?.balanceVersion).toBeUndefined();
    expect(afterOpeningEdit?.balanceReconcileGeneration).toBe(2);
    const pending = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'accounts',
      paginationOpts: { numItems: 10, cursor: null },
    });
    assert(pending.section === 'accounts');
    expect(pending.page[0]?.balanceStatus).toBe('pending_migration');

    // 3. Scheduled bounded reconciliation finishes and converges to exact ground truth:
    // 250_000 - 600*100 - 1_000 = 189_000
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
    const [afterReconcile, groundTruth] = await t.run(async (ctx) => {
      const doc = await ctx.db.get(accLarge);
      const computed = doc ? await computeAccountBalanceMinor(ctx, doc) : null;
      return [doc, computed] as const;
    });
    expect(afterReconcile?.balanceMinor).toBe(189_000n);
    expect(afterReconcile?.balanceMinor).toBe(groundTruth);
    expect(afterReconcile?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
    expect(afterReconcile?.balanceReconcileGeneration).toBeUndefined();
    expect(afterReconcile?.updatedAt).toBe(afterOpeningEdit?.updatedAt);
    const refreshed = await authenticated.query(api.sync.queries.bootstrapSection, {
      section: 'accounts',
      paginationOpts: { numItems: 10, cursor: null },
    });
    assert(refreshed.section === 'accounts');
    expect(refreshed.page[0]).toMatchObject({ balanceStatus: 'ready', balanceMinor: 189_000n });
    const changes = await authenticated.query(api.sync.queries.changes, {
      afterRevision: pending.latestRevision,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(changes.page).toHaveLength(1);
    expect(changes.page[0]).toMatchObject({ entityType: 'accounts', documentId: accLarge });
    expect(changes.page[0]?.document).toBeUndefined();
    expect(refreshed.latestRevision).toBe(changes.latestRevision);

    // 4. Subsequent writes now apply O(1) incremental deltas on the reconciled balance
    await authenticated.mutation(api.transactions.mutations.create, {
      accountId: accLarge,
      type: 'expense',
      amountMinor: 500n,
      currency: 'INR',
      title: 'Post-Reconcile Expense',
      occurredAt: 5_001,
      clientMutationId: 'large-legacy-post-reconcile',
    });
    const afterFollowup = await t.run((ctx) => ctx.db.get(accLarge));
    expect(afterFollowup?.balanceMinor).toBe(188_500n);
    expect(afterFollowup?.balanceVersion).toBe(ACCOUNT_BALANCE_VERSION);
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
    if (memberBootstrap.section !== 'groupMemberships') {
      throw new Error(`Expected groupMemberships section, got ${memberBootstrap.section}`);
    }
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
    if (ownerBootstrap.section !== 'groupMemberships') {
      throw new Error(`Expected groupMemberships section, got ${ownerBootstrap.section}`);
    }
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
