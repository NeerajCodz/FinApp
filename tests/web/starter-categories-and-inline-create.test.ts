import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../packages/ui/src/web/index';
import {
  DEFAULT_STARTER_EXPENSE_KEY,
  DEFAULT_STARTER_INCOME_KEY,
  STARTER_CATEGORIES,
  TransactionFormScreen,
  buildQuickCategoryCreateWrite,
  buildQuickTransactionAccountCreateWrite,
  buildTransactionCreateWrite,
  resolveDefaultCategory,
  safeInternalReturnPath,
  seedStarterCategoriesLocally,
  starterCategoryClientId,
  starterCategoryMutationId,
  starterDefaultCategoryMutationId,
} from '../../packages/ui/src/finance/web/index';
import { commitLocalWrite, listOutbox, readLocal } from '@/lib/offline/repository';

const repoRoot = resolve(import.meta.dirname, '../..');

const withTheme = (node: React.ReactElement) =>
  React.createElement(ThemeProvider, { forcedMode: 'dark', children: node });

describe('starter category local seeding', () => {
  it('seeds all editable starter categories and default category links once via offline repository', async () => {
    const userId = 'user-starter-offline';
    const result = await seedStarterCategoriesLocally({
      userId,
      existingCategories: await readLocal(userId, 'category'),
      profile: { id: `profile:${userId}`, ownerId: userId, defaultCurrency: 'USD' },
      profileRecordId: `profile:${userId}`,
      now: 1_700_000_000_000,
      commitWrite: commitLocalWrite,
    });

    const expectedFoodId = starterCategoryClientId(userId, DEFAULT_STARTER_EXPENSE_KEY);
    const expectedSalaryId = starterCategoryClientId(userId, DEFAULT_STARTER_INCOME_KEY);

    expect(result).toEqual({
      seededCount: STARTER_CATEGORIES.length,
      defaultExpenseCategoryId: expectedFoodId,
      defaultIncomeCategoryId: expectedSalaryId,
    });

    const storedCategories = await readLocal(userId, 'category');
    expect(storedCategories).toHaveLength(STARTER_CATEGORIES.length);
    for (const starter of STARTER_CATEGORIES) {
      const record = storedCategories.find(
        (item) => item.id === starterCategoryClientId(userId, starter.key),
      );
      expect(record).toBeDefined();
      expect(record?.isSystem).toBe(false);
      expect(record?.name).toBe(starter.name);
      expect(record?.kind).toBe(starter.kind);
    }

    // Writes can share a timestamp. The repository orders ties by outbox ID, not insertion order.
    const outbox = await listOutbox(userId);
    const categoryMutations = outbox.filter((item) => item.operation === 'category.create');
    expect(categoryMutations.map((item) => item.clientMutationId).sort()).toEqual(
      STARTER_CATEGORIES.map(({ key }) => starterCategoryMutationId(userId, key)).sort(),
    );

    const defaultMutations = outbox.filter((item) => item.operation === 'user.defaultCategory');
    expect(defaultMutations).toHaveLength(2);
    expect(defaultMutations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          clientMutationId: starterDefaultCategoryMutationId(userId, 'expense'),
          dependencies: [`category:${expectedFoodId}`],
        }),
        expect.objectContaining({
          clientMutationId: starterDefaultCategoryMutationId(userId, 'income'),
          dependencies: [`category:${expectedSalaryId}`],
        }),
      ]),
    );

    // Calling again after categories exist must be a no-op
    const secondRun = await seedStarterCategoriesLocally({
      userId,
      existingCategories: await readLocal(userId, 'category'),
      profile: { id: `profile:${userId}`, ownerId: userId, defaultCurrency: 'USD' },
      profileRecordId: `profile:${userId}`,
      commitWrite: commitLocalWrite,
    });
    expect(secondRun).toEqual({ seededCount: 0 });
  });

  it('never re-seeds when the user already has archived categories', async () => {
    const commitWrite = vi.fn(async () => 'id');
    const result = await seedStarterCategoriesLocally({
      userId: 'user-existing',
      existingCategories: [
        {
          id: 'cat-archived',
          ownerId: 'user-existing',
          name: 'Old Category',
          archivedAt: 1_700_000_000_000,
        },
      ],
      profile: { id: 'profile:user-existing', ownerId: 'user-existing' },
      profileRecordId: 'profile:user-existing',
      commitWrite,
    });

    expect(result).toEqual({ seededCount: 0 });
    expect(commitWrite).not.toHaveBeenCalled();
  });
});

describe('safeInternalReturnPath and quick-create offline dependency links', () => {
  it('accepts safe internal paths and rejects open redirects', () => {
    expect(safeInternalReturnPath('/transaction/new')).toBe('/transaction/new');
    expect(safeInternalReturnPath('/transaction/new?type=expense')).toBe(
      '/transaction/new?type=expense',
    );
    expect(safeInternalReturnPath('  /categories  ')).toBe('/categories');
    expect(safeInternalReturnPath(null)).toBeNull();
    expect(safeInternalReturnPath('')).toBeNull();
    expect(safeInternalReturnPath('https://evil.example/phish')).toBeNull();
    expect(safeInternalReturnPath('//evil.example/phish')).toBeNull();
    expect(safeInternalReturnPath('/\\evil.example')).toBeNull();
    expect(safeInternalReturnPath('javascript:alert(1)')).toBeNull();
    expect(safeInternalReturnPath('/transaction/new\r\nSet-Cookie: a=b')).toBeNull();
  });

  it('prefers matching category kind when resolving default category', () => {
    const categories = [
      { id: 'cat-food', name: 'Food & Dining', kind: 'expense' as const },
      { id: 'cat-salary', name: 'Salary', kind: 'income' as const },
    ];
    expect(resolveDefaultCategory(categories, undefined, 'income', '')?.id).toBe('cat-salary');
    expect(resolveDefaultCategory(categories, undefined, 'expense', '')?.id).toBe('cat-food');
    expect(
      resolveDefaultCategory(
        categories,
        { defaultExpenseCategoryId: 'cat-food', defaultIncomeCategoryId: 'cat-salary' },
        'income',
        '',
      )?.id,
    ).toBe('cat-salary');
  });

  it('preserves offline account:<localId> and category:<localId> dependency links when creating inline then saving a transaction', async () => {
    const userId = `user-inline-offline-${Date.now()}`;

    const catWrite = buildQuickCategoryCreateWrite({
      ownerId: userId,
      name: '  Subscriptions  ',
      kind: 'expense',
      icon: 'lucide:Repeat',
      now: 1000,
    });
    expect(catWrite.record.isSystem).toBe(false);
    const localCategoryId = await commitLocalWrite(
      userId,
      'category',
      'category.create',
      catWrite.record,
      catWrite.payload,
    );

    const accWrite = buildQuickTransactionAccountCreateWrite({
      ownerId: userId,
      name: '  Cash Wallet  ',
      type: 'cash',
      currency: 'usd',
      openingBalance: '25.50',
      now: 1000,
    });
    expect(accWrite.record.currency).toBe('USD');
    expect(accWrite.record.openingBalanceMinor).toBe(2550n);
    const localAccountId = await commitLocalWrite(
      userId,
      'account',
      'account.create',
      accWrite.record,
      accWrite.payload,
    );

    const storedAccounts = await readLocal(userId, 'account');
    const storedCategories = await readLocal(userId, 'category');
    const localAccount = storedAccounts.find((item) => item.id === localAccountId);
    const localCategory = storedCategories.find((item) => item.id === localCategoryId);
    expect(localAccount).toBeDefined();
    expect(localCategory).toBeDefined();

    const txWrite = buildTransactionCreateWrite({
      userId,
      type: 'expense',
      title: 'Streaming plan',
      amount: '15.00',
      merchant: '',
      note: '',
      occurredAt: 1_700_000_000_000,
      hasTime: false,
      items: null,
      destination: undefined,
      account: localAccount as { id: string; name: string; currency?: string; syncState?: string },
      category: localCategory as { id: string; name: string; syncState?: string },
    });
    expect(txWrite.options.dependencies).toEqual([
      `account:${localAccountId}`,
      `category:${localCategoryId}`,
    ]);
  });
});

describe('onboarding Step 3 hydration guard, returnTo wiring, and TransactionFormScreen rendering', () => {
  it('guards displayName and username hydration with one-time refs and seeds starters on both clients', () => {
    const webOnboarding = readFileSync(
      resolve(repoRoot, 'apps/web/app/onboarding/screen.tsx'),
      'utf8',
    );
    const mobileOnboarding = readFileSync(
      resolve(repoRoot, 'apps/mobile/app/(auth)/onboarding.tsx'),
      'utf8',
    );

    for (const source of [webOnboarding, mobileOnboarding]) {
      expect(source).toContain('initializedDisplayName');
      expect(source).toContain('initializedUsername');
      expect(source).toContain('seedStarterCategoriesLocally');
      expect(source).toContain("readLocal(userId, 'category')");
    }
  });

  it('wires validated returnTo support on web and mobile full creation routes', () => {
    for (const relPath of [
      'apps/web/app/(finance)/categories/new/screen.tsx',
      'apps/mobile/app/categories/new.tsx',
      'apps/web/app/(finance)/accounts/new/screen.tsx',
      'apps/mobile/app/accounts/new.tsx',
    ]) {
      const source = readFileSync(resolve(repoRoot, relPath), 'utf8');
      expect(source).toContain('safeInternalReturnPath');
    }
  });

  it('renders TransactionFormScreen with pre-selected starter category and inline quick-create handlers wired', () => {
    const html = renderToStaticMarkup(
      withTheme(
        React.createElement(TransactionFormScreen, {
          mode: 'create',
          type: 'expense',
          title: 'Morning coffee',
          amount: '12.50',
          merchant: '',
          note: '',
          occurredAt: 1_700_000_000_000,
          hasTime: false,
          currency: 'USD',
          accounts: [{ id: 'acc-1', name: 'Checking', currency: 'USD' }],
          categories: [{ id: 'cat-food', name: 'Food & Dining', icon: 'lucide:Utensils' }],
          accountId: 'acc-1',
          categoryId: 'cat-food',
          destinationId: '',
          onTypeChange: vi.fn(),
          onTitleChange: vi.fn(),
          onAmountChange: vi.fn(),
          onMerchantChange: vi.fn(),
          onNoteChange: vi.fn(),
          onAccountChange: vi.fn(),
          onCategoryChange: vi.fn(),
          onDestinationChange: vi.fn(),
          onDateChange: vi.fn(),
          onHasTimeChange: vi.fn(),
          onSubmit: vi.fn(),
          onBack: vi.fn(),
          onCreateCategory: vi.fn(async () => 'cat-new'),
          onCreateAccount: vi.fn(async () => 'acc-new'),
          currencies: ['USD', 'INR', 'EUR'],
        }),
      ),
    );

    expect(html).toContain('Food &amp; Dining');
    expect(html).toContain('Checking');
    expect(html).toContain('Morning coffee');
    expect(html).toContain('12.50');
  });
});
