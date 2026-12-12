import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';

const modules = import.meta.glob('../../convex/**/*.ts');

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
});
