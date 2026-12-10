import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());
const modules = import.meta.glob('../../convex/**/*.ts');

describe('list transaction details', () => {
  it('shows merchant and note only to the owner of each transaction, never to anonymous viewers', async () => {
    const t = convexTest(schema, modules);
    const owner = { subject: 'list-owner', email: 'owner@example.com', name: 'Owner' };
    const editor = { subject: 'list-editor', email: 'editor@example.com', name: 'Editor' };
    const ownerId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: owner.subject,
        email: owner.email,
        name: owner.name,
        username: 'list_owner',
      }),
    );
    const editorId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: editor.subject,
        email: editor.email,
        name: editor.name,
        username: 'list_editor',
      }),
    );
    const makeAccount = (person: typeof owner) =>
      t
        .withIdentity(person)
        .mutation(api.accounts.mutations.create, {
          name: 'Bank',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 0n,
          isIncludedInTotal: true,
        });
    const ownerAccount = await makeAccount(owner);
    const editorAccount = await makeAccount(editor);
    const token = 'a'.repeat(64);
    const listId = await t.run(async (ctx) => {
      const id = await ctx.db.insert('transactionLists', {
        ownerId,
        name: 'Shared',
        shareMode: 'link',
        transactionCount: 2,
        showCategory: false,
        showDateTime: false,
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('transactionListShares', {
        listId: id,
        userId: editorId,
        role: 'editor',
        createdAt: 1,
      });
      await ctx.db.insert('transactionListLinks', {
        listId: id,
        token,
        role: 'viewer',
        createdBy: ownerId,
        createdAt: 1,
      });
      for (const [index, transactionOwner, accountId] of [
        [0, ownerId, ownerAccount],
        [1, editorId, editorAccount],
      ] as const) {
        const transactionId = await ctx.db.insert('transactions', {
          ownerId: transactionOwner,
          accountId,
          type: 'expense',
          amountMinor: 100n,
          currency: 'INR',
          title: `Transaction ${index}`,
          merchant: `Merchant ${index}`,
          note: `Private note ${index}`,
          occurredAt: 1,
          status: 'posted',
          createdAt: 1,
          updatedAt: 1,
        });
        await ctx.db.insert('transactionListItems', {
          listId: id,
          transactionId,
          position: index,
          createdAt: 1,
        });
      }
      return id;
    });
    const ownerItems = (await t.withIdentity(owner).query(api.lists.queries.get, { listId }))!
      .items;
    const editorItems = (await t.withIdentity(editor).query(api.lists.queries.get, { listId }))!
      .items;
    const publicItems = (await t.query(api.lists.queries.getPublic, { token }))!.items;
    expect(ownerItems[0]?.privateDetails).toEqual({
      merchant: 'Merchant 0',
      note: 'Private note 0',
    });
    expect(ownerItems[1]?.privateDetails).toBeUndefined();
    expect(editorItems[0]?.privateDetails).toBeUndefined();
    expect(editorItems[1]?.privateDetails).toEqual({
      merchant: 'Merchant 1',
      note: 'Private note 1',
    });
    expect(publicItems.every((item) => item.privateDetails === undefined)).toBe(true);
    expect(
      [...ownerItems, ...editorItems, ...publicItems].every(
        (item) => item.occurredAt === undefined && item.categoryName === undefined,
      ),
    ).toBe(true);
  });
});
