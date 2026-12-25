import { parseMinor } from './money';
import { entityColorSwatches } from './color-picker-data';
import { validateCategoryIcon } from './categoryForm';

export type QuickCategoryKind = 'expense' | 'income';

export type QuickCategoryInput = {
  name: string;
  kind: QuickCategoryKind;
  icon?: string;
};

export type QuickCategoryCreateHandler = (input: QuickCategoryInput) => Promise<string>;

export type QuickCategoryIconOption = {
  readonly value: string;
  readonly label: string;
};

/** Compact 6-icon row for inline expense category quick-create (matches Stitch design). */
export const QUICK_EXPENSE_CATEGORY_ICONS: readonly QuickCategoryIconOption[] = [
  { value: 'lucide:Repeat', label: 'Subscriptions' },
  { value: 'lucide:Film', label: 'Entertainment' },
  { value: 'lucide:Plane', label: 'Travel' },
  { value: 'lucide:Dumbbell', label: 'Fitness' },
  { value: 'lucide:PawPrint', label: 'Pets' },
  { value: 'lucide:ShoppingBag', label: 'Shopping' },
] as const;

/** Compact 6-icon row for inline income category quick-create. */
export const QUICK_INCOME_CATEGORY_ICONS: readonly QuickCategoryIconOption[] = [
  { value: 'lucide:Briefcase', label: 'Salary' },
  { value: 'lucide:Coins', label: 'Bonus' },
  { value: 'lucide:TrendingUp', label: 'Investments' },
  { value: 'lucide:Gift', label: 'Gifts' },
  { value: 'lucide:Landmark', label: 'Interest' },
  { value: 'lucide:Wallet', label: 'Other income' },
] as const;

export function quickCategoryIconsFor(kind: QuickCategoryKind): readonly QuickCategoryIconOption[] {
  return kind === 'income' ? QUICK_INCOME_CATEGORY_ICONS : QUICK_EXPENSE_CATEGORY_ICONS;
}

export function buildQuickCategoryCreateWrite(input: {
  ownerId: string;
  name: string;
  kind: QuickCategoryKind;
  icon?: string;
  color?: string;
  now?: number;
}) {
  const name = input.name.trim();
  if (!name) throw new Error('Enter a category name.');
  const icon = input.icon?.trim() || undefined;
  validateCategoryIcon(icon);
  const now = input.now ?? Date.now();
  const base = {
    name,
    kind: input.kind,
    ...(icon ? { icon } : {}),
    ...(input.color ? { color: input.color } : {}),
  };
  return {
    record: {
      ownerId: input.ownerId,
      ...base,
      isSystem: false,
      sortOrder: now,
      createdAt: now,
      updatedAt: now,
    },
    payload: base,
  };
}

export type QuickTransactionAccountType = 'cash' | 'bank' | 'card' | 'wallet' | 'loan' | 'other';

export const QUICK_TRANSACTION_ACCOUNT_TYPES: readonly {
  value: QuickTransactionAccountType;
  label: string;
}[] = [
  { value: 'bank', label: 'Bank' },
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'loan', label: 'Loan' },
  { value: 'other', label: 'Other' },
] as const;

export type QuickTransactionAccountInput = {
  name: string;
  type: QuickTransactionAccountType;
  currency: string;
  openingBalance?: string;
};

export type QuickTransactionAccountCreateHandler = (
  input: QuickTransactionAccountInput,
) => Promise<string>;

const MAX_OPENING_BALANCE_MINOR = 9_223_372_036_854_775_807n;

export function buildQuickTransactionAccountCreateWrite(input: {
  ownerId: string;
  name: string;
  type: QuickTransactionAccountType;
  currency: string;
  openingBalance?: string;
  color?: string;
  now?: number;
}) {
  const name = input.name.trim();
  const currency = input.currency.trim().toUpperCase();
  if (!name) throw new Error('Enter an account name.');
  if (!currency) throw new Error('Choose a currency.');
  const trimmedBalance = (input.openingBalance ?? '').trim();
  let openingBalanceMinor = 0n;
  if (trimmedBalance) {
    try {
      openingBalanceMinor = parseMinor(trimmedBalance, currency);
    } catch {
      throw new Error('Enter a valid non-negative opening balance.');
    }
    if (openingBalanceMinor < 0n || openingBalanceMinor > MAX_OPENING_BALANCE_MINOR) {
      throw new Error('Enter a valid non-negative opening balance.');
    }
  }
  const color = input.color ?? entityColorSwatches[0].value;
  const now = input.now ?? Date.now();
  const customType = input.type === 'other' ? 'Other' : undefined;
  return {
    record: {
      ownerId: input.ownerId,
      name,
      type: input.type,
      ...(customType ? { customType } : {}),
      color,
      currency,
      openingBalanceMinor,
      balanceMinor: openingBalanceMinor,
      isIncludedInTotal: true,
      includeInAnalytics: true,
      createdAt: now,
      updatedAt: now,
    },
    payload: {
      name,
      type: input.type,
      ...(customType ? { customType } : {}),
      color,
      currency,
      openingBalanceMinor,
      isIncludedInTotal: true,
      includeInAnalytics: true,
    },
  };
}
