import type { ReceiptField } from '../ai/receiptScan';

export type TransactionType = 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment';
export type SemanticType = TransactionType | 'split' | 'settlement';
export type MoneySize = 'hero' | 'display' | 'body';
export type VisualTone =
  'accent' | 'income' | 'expense' | 'split' | 'settlement' | 'warning' | 'destructive' | 'neutral';

export type QuickType = 'expense' | 'income' | 'transfer' | 'split';
export type AttachSource = 'camera' | 'library' | 'files';

/** A file on the form: picked (pending upload) or already attached. */
export type QuickAttachment = {
  key: string;
  name: string;
  mimeType: string;
  /** Local preview (picked image) or download URL (attached). */
  previewUrl?: string | null;
  /** Download URL of an attached file. */
  url?: string | null;
  pending?: boolean;
};

export type ReceiptReview = {
  fields: readonly ReceiptField[];
  itemIds: readonly string[];
  warnings: readonly string[];
};

export type TransactionTableItem = {
  id: string;
  title: string;
  note?: string;
  merchant?: string;
  category: string;
  categoryIcon?: string;
  account?: string;
  destination?: string;
  date: string;
  amountMinor: bigint;
  currency: string;
  type: TransactionType;
};

export const semanticLabels: Record<SemanticType, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  split: 'Split',
  settlement: 'Settlement',
  refund: 'Refund',
  adjustment: 'Adjustment',
};
