import React from 'react';
import {
  computeLineItems,
  formatLineAmount,
  lineItemsTotalInput,
  startItemizing,
  type LineItemDraft,
} from './lineItems';
import type {
  AttachSource,
  QuickAttachment,
  QuickType,
  ReceiptReview,
  TransactionTableItem,
} from './types';
import type {
  QuickCategoryCreateHandler,
  QuickTransactionAccountCreateHandler,
} from './quickCreate';

export type TransactionFormType = 'expense' | 'income' | 'transfer';
export type TransactionFormOption = { id: string; name: string; currency?: string; icon?: string };
export type TransactionFormPicker = 'account' | 'category' | 'destination' | 'date' | null;
export type TransactionFormExtra = 'note' | 'merchant' | 'more';

export type TransactionFormScreenProps<OnSubmit = () => void> = {
  mode: 'create' | 'edit';
  type: TransactionFormType;
  title: string;
  amount: string;
  merchant: string;
  note: string;
  occurredAt: number;
  hasTime: boolean;
  currency: string;
  accounts: readonly TransactionFormOption[];
  categories: readonly TransactionFormOption[];
  accountId: string;
  categoryId: string;
  destinationId: string;
  loading?: boolean;
  saving?: boolean;
  error?: string | null;
  dataError?: string | null;
  onTypeChange: (type: TransactionFormType) => void;
  onTitleChange: (value: string) => void;
  onAmountChange: (value: string) => void;
  onMerchantChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onCategoryChange: (id: string) => void;
  onDestinationChange: (id: string) => void;
  onDateChange: (value: number) => void;
  onHasTimeChange: (enabled: boolean) => void;
  onSubmit: OnSubmit;
  onBack: () => void;
  onAddAccount?: () => void;
  onManageCategories?: () => void;
  /** Inline quick-create handler for categories inside the Category picker sheet. */
  onCreateCategory?: QuickCategoryCreateHandler;
  /** Inline quick-create handler for accounts inside the Account picker sheet. */
  onCreateAccount?: QuickTransactionAccountCreateHandler;
  /** Supported currency codes for inline account creation. */
  currencies?: readonly string[];
  signedIn?: boolean;
  unavailableMessage?: string;
  submitDisabled?: boolean;
  /** Shows a "Split" segment (create mode) that opens the group expense flow. */
  onSplitExpense?: () => void;
  status?: string;
  referenceId?: string;
  /** Kept for API compatibility; the compact form no longer shows a side panel. */
  similarTransactions?: readonly TransactionTableItem[];
  onOpenTransaction?: (id: string) => void;
  /** Line items (`null`: not itemized). The amount is their sum while itemized. */
  items?: readonly LineItemDraft[] | null;
  /** Enables the "Itemize" extra. */
  onItemsChange?: (items: LineItemDraft[] | null) => void;
  /** Opens a picker for a photo or file attachment; the Attach tile shows only with it. */
  onAttach?: (source: AttachSource) => void;
  /** Picked (pending) and attached files. */
  attachments?: readonly QuickAttachment[];
  onRemoveAttachment?: (key: string) => void;
  onOpenAttachment?: (item: QuickAttachment) => void;
  /** The "AI scan" button (receipt scan prefill; create mode, not transfers). */
  receiptScan?: React.ReactNode;
  /** What a receipt scan was unsure about; highlights those fields. */
  review?: ReceiptReview | null;
  onDismissReview?: () => void;
};

export function deriveTransactionFormViewModel<OnSubmit>(
  p: TransactionFormScreenProps<OnSubmit>,
  open: Record<TransactionFormExtra, boolean>,
) {
  const heading =
    p.mode === 'edit'
      ? 'Edit'
      : p.type === 'income'
        ? 'New income'
        : p.type === 'transfer'
          ? 'New transfer'
          : 'New expense';
  const saving = Boolean(p.saving);
  const account = p.accounts.find((item) => item.id === p.accountId);
  const category = p.categories.find((item) => item.id === p.categoryId);
  const destination = p.accounts.find((item) => item.id === p.destinationId);
  const destinations = p.accounts.filter(
    (item) => item.id !== p.accountId && item.currency === account?.currency,
  );
  const itemCurrency = account?.currency ?? p.currency;
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(p.review?.fields.includes(field));
  const canItemize = Boolean(p.onItemsChange) && p.type !== 'transfer';
  const showNote = open.note || Boolean(p.note);
  const showMerchant = p.type !== 'transfer' && (open.merchant || Boolean(p.merchant));
  const types: QuickType[] =
    p.mode === 'create' && p.onSplitExpense
      ? ['expense', 'income', 'transfer', 'split']
      : ['expense', 'income', 'transfer'];
  const itemizedTotal = p.items
    ? formatLineAmount(computeLineItems(p.items, itemCurrency).totalMinor, itemCurrency)
    : undefined;
  const toggleItems = () => {
    if (!p.onItemsChange) return;
    if (!p.items) p.onItemsChange(startItemizing(p.amount, p.title));
    else {
      const total = computeLineItems(p.items, itemCurrency).totalMinor;
      if (total > 0n) p.onAmountChange(lineItemsTotalInput(total, itemCurrency));
      p.onItemsChange(null);
    }
  };
  const attachments = p.attachments ?? [];
  const hasMore = p.mode === 'edit';
  const submitLabel = saving ? 'Saving…' : p.mode === 'create' ? 'Add' : 'Save';

  return {
    heading,
    saving,
    account,
    category,
    destination,
    destinations,
    itemCurrency,
    flagged,
    canItemize,
    showNote,
    showMerchant,
    types,
    itemizedTotal,
    toggleItems,
    attachments,
    hasMore,
    submitLabel,
  };
}

export function useTransactionFormViewModel<OnSubmit>(p: TransactionFormScreenProps<OnSubmit>) {
  const [picker, setPicker] = React.useState<TransactionFormPicker>(null);
  const [open, setOpen] = React.useState<Record<TransactionFormExtra, boolean>>({
    note: false,
    merchant: false,
    more: false,
  });
  const toggle = (key: TransactionFormExtra) =>
    setOpen((current) => ({ ...current, [key]: !current[key] }));

  const derived = deriveTransactionFormViewModel(p, open);

  return {
    ...derived,
    picker,
    setPicker,
    open,
    setOpen,
    toggle,
  };
}
