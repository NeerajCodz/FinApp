import type { TransactionType } from './transactionTypes';

/** FinApp's display-sign convention: expenses negate their stored amount, other types keep it. */
export function signedMinor(amount: bigint, type: TransactionType): bigint {
  return type === 'expense' ? -amount : amount;
}
