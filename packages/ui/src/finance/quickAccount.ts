import { entityColorSwatches } from './color-picker-data';

export type QuickAccountType = 'cash' | 'bank' | 'card' | 'wallet';

export type QuickAccountInput = {
  name: string;
  type: QuickAccountType;
};

export type QuickAccountCreateHandler = (input: QuickAccountInput) => Promise<string>;

export const DEFAULT_QUICK_ACCOUNT_TYPE: QuickAccountType = 'bank';

export const DEFAULT_QUICK_ACCOUNT_COLOR = entityColorSwatches[0].value;

export const QUICK_ACCOUNT_TYPES: readonly { value: QuickAccountType; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
  { value: 'card', label: 'Card' },
  { value: 'wallet', label: 'Wallet' },
] as const;

export type QuickAccountWriteInput = {
  ownerId: string;
  name: string;
  type: QuickAccountType;
  currency: string;
  color?: string;
  now?: number;
};

export type QuickAccountWrite = {
  record: {
    ownerId: string;
    name: string;
    type: QuickAccountType;
    color: string;
    currency: string;
    openingBalanceMinor: bigint;
    balanceMinor: bigint;
    isIncludedInTotal: boolean;
    includeInAnalytics: boolean;
    createdAt: number;
    updatedAt: number;
  };
  payload: {
    name: string;
    type: QuickAccountType;
    color: string;
    currency: string;
    openingBalanceMinor: bigint;
    isIncludedInTotal: boolean;
    includeInAnalytics: boolean;
  };
};

/**
 * Builds the optimistic local record and `account.create` outbox payload for inline quick account
 * creation. Opening balance is locked to zero and currency is locked to the active group currency.
 */
export function buildQuickAccountCreateWrite(input: QuickAccountWriteInput): QuickAccountWrite {
  const name = input.name.trim();
  const currency = input.currency.trim().toUpperCase();
  if (!name) throw new Error('Enter an account name.');
  if (!currency) throw new Error('Choose a group with a currency first.');
  const color = input.color ?? DEFAULT_QUICK_ACCOUNT_COLOR;
  const now = input.now ?? Date.now();
  return {
    record: {
      ownerId: input.ownerId,
      name,
      type: input.type,
      color,
      currency,
      openingBalanceMinor: 0n,
      balanceMinor: 0n,
      isIncludedInTotal: true,
      includeInAnalytics: true,
      createdAt: now,
      updatedAt: now,
    },
    payload: {
      name,
      type: input.type,
      color,
      currency,
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
      includeInAnalytics: true,
    },
  };
}
