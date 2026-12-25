'use client';

import React from 'react';
import {
  ArrowRight,
  CalendarDays,
  Ellipsis,
  ListPlus,
  NotebookPen,
  Paperclip,
  Store,
  Tag,
  Wallet,
} from 'lucide-react';
import { Button, Sheet } from '@finapp/ui/web';
import { formDateLabel } from '../datetime';
import {
  QUICK_TRANSACTION_ACCOUNT_TYPES,
  quickCategoryIconsFor,
  type QuickCategoryCreateHandler,
  type QuickCategoryKind,
  type QuickTransactionAccountCreateHandler,
  type QuickTransactionAccountType,
} from '../quickCreate';
import { describeSyncError } from '../syncErrors';
import {
  useTransactionFormViewModel,
  type TransactionFormOption,
  type TransactionFormScreenProps as SharedTransactionFormScreenProps,
  type TransactionFormType,
} from '../useTransactionFormViewModel';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice } from './ReceiptScan';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import {
  AmountRow,
  ChipRow,
  FieldChip,
  InlineError,
  PickerSheet,
  PrimaryAction,
  AttachButton,
  AttachmentStrip,
  ExtraTile,
  ExtraTiles,
  QuickFormHeader,
  QuickFormLayout,
  TypeSegment,
  quickFormStyles as s,
} from './QuickForm';

export type { TransactionFormOption, TransactionFormType };
export type TransactionFormScreenProps = SharedTransactionFormScreenProps<
  (event: React.FormEvent<HTMLFormElement>) => void
>;

export function TransactionFormScreen(p: TransactionFormScreenProps) {
  const {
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
    picker,
    setPicker,
    open,
    toggle,
  } = useTransactionFormViewModel(p);
  const message = (text: string, alert = false) => (
    <QuickFormLayout
      header={<QuickFormHeader title={heading} onClose={p.onBack} />}
      footer={<PrimaryAction label="Close" onPress={p.onBack} />}
    >
      <p role={alert ? 'alert' : 'status'} className={s.muted}>
        {text}
      </p>
    </QuickFormLayout>
  );
  if (!p.signedIn && p.signedIn !== undefined)
    return message('Sign in to manage your personal transactions.');
  if (p.unavailableMessage) return message(p.unavailableMessage, true);
  if (p.loading) return message('Loading…');

  return (
    <>
      <QuickFormLayout
        onSubmit={p.onSubmit}
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          <>
            {p.dataError ? <InlineError text={p.dataError} /> : null}
            {p.error ? <InlineError text={p.error} /> : null}
            <PrimaryAction submit label={submitLabel} disabled={saving || p.submitDisabled} />
          </>
        }
      >
        <TypeSegment
          value={p.type}
          types={types}
          disabled={saving}
          onChange={(next) =>
            next === 'split' ? p.onSplitExpense?.() : p.onTypeChange(next as TransactionFormType)
          }
        />
        {p.mode === 'create' && p.type !== 'transfer' && p.receiptScan ? (
          <div className={s.actions}>{p.receiptScan}</div>
        ) : null}
        {p.review ? <ReceiptReviewNotice review={p.review} onDismiss={p.onDismissReview} /> : null}
        <AmountRow
          currency={itemCurrency}
          value={p.amount}
          onChangeText={p.onAmountChange}
          autoFocus={p.mode === 'create' && !p.amount}
          disabled={saving}
          flagged={flagged('amount') || flagged('currency')}
          total={itemizedTotal}
        />
        {p.type !== 'transfer' ? (
          <input
            className={s.input}
            aria-label="Title"
            placeholder="Title"
            value={p.title}
            maxLength={120}
            disabled={saving}
            data-flagged={flagged('merchant') || undefined}
            onChange={(event) => p.onTitleChange(event.currentTarget.value)}
          />
        ) : null}
        <ChipRow>
          {p.type !== 'transfer' ? (
            <FieldChip
              label="Category"
              icon={
                category?.icon ? <EntityIcon value={category.icon} size={18} /> : <Tag size={18} />
              }
              value={category?.name}
              placeholder="Category"
              invalid={!p.categories.length}
              onPress={() => setPicker('category')}
            />
          ) : null}
          <FieldChip
            label={p.type === 'transfer' ? 'From account' : 'Account'}
            icon={<Wallet size={18} />}
            value={account?.name}
            placeholder={p.type === 'transfer' ? 'From' : 'Account'}
            invalid={!p.accounts.length}
            onPress={() => setPicker('account')}
          />
          {p.type === 'transfer' ? (
            <FieldChip
              label="To account"
              icon={<ArrowRight size={18} />}
              value={destination?.name}
              placeholder="To"
              invalid={Boolean(account) && destinations.length === 0}
              onPress={() => setPicker('destination')}
            />
          ) : null}
          <FieldChip
            label="Date"
            icon={<CalendarDays size={18} />}
            value={formDateLabel(p.occurredAt, p.hasTime)}
            placeholder="Date"
            flagged={flagged('occurredAt')}
            onPress={() => setPicker('date')}
          />
        </ChipRow>
        <ExtraTiles>
          {p.onAttach ? (
            <AttachButton
              icon={Paperclip}
              active={attachments.length > 0}
              disabled={saving}
              onAttach={p.onAttach}
            />
          ) : null}
          <ExtraTile
            label="Notes"
            icon={NotebookPen}
            active={showNote}
            onPress={() => toggle('note')}
          />
          {p.type !== 'transfer' ? (
            <ExtraTile
              label="Merchant"
              icon={Store}
              active={showMerchant}
              tone={flagged('merchant') && !showMerchant ? 'warning' : undefined}
              onPress={() => toggle('merchant')}
            />
          ) : null}
          {canItemize ? (
            <ExtraTile
              label="Items"
              icon={ListPlus}
              active={Boolean(p.items)}
              disabled={saving}
              onPress={toggleItems}
            />
          ) : null}
          {hasMore ? (
            <ExtraTile
              label="More"
              icon={Ellipsis}
              active={open.more}
              onPress={() => toggle('more')}
            />
          ) : null}
        </ExtraTiles>
        {p.type === 'transfer' && account && destinations.length === 0 ? (
          <LinkLine
            text={`No other ${account.currency ?? ''} account.`}
            action="Add"
            onPress={p.onCreateAccount ? () => setPicker('destination') : p.onAddAccount}
          />
        ) : null}
        {!p.accounts.length ? (
          <LinkLine
            text="No accounts."
            action="Add"
            onPress={p.onCreateAccount ? () => setPicker('account') : p.onAddAccount}
          />
        ) : null}
        {p.type !== 'transfer' && !p.categories.length ? (
          <LinkLine
            text="No categories."
            action="Create"
            onPress={p.onCreateCategory ? () => setPicker('category') : p.onManageCategories}
          />
        ) : null}
        <AttachmentStrip
          items={attachments}
          onRemove={p.onRemoveAttachment}
          onOpen={p.onOpenAttachment}
        />
        {p.items && canItemize ? (
          <LineItemsEditor
            rows={p.items}
            currency={itemCurrency}
            disabled={saving}
            reviewIds={p.review?.itemIds}
            onChange={p.onItemsChange!}
          />
        ) : null}
        {showMerchant ? (
          <input
            className={s.input}
            aria-label="Merchant"
            placeholder="Merchant"
            value={p.merchant}
            maxLength={120}
            disabled={saving}
            data-flagged={flagged('merchant') || undefined}
            onChange={(event) => p.onMerchantChange(event.currentTarget.value)}
          />
        ) : null}
        {showNote ? (
          <textarea
            className={s.input}
            aria-label="Note"
            placeholder="Note"
            value={p.note}
            maxLength={500}
            rows={2}
            disabled={saving}
            onChange={(event) => p.onNoteChange(event.currentTarget.value)}
          />
        ) : null}
        {hasMore && open.more ? (
          <p className={s.muted}>
            {p.status ?? 'Saved'}
            {p.referenceId ? ` · ${p.referenceId}` : ''}
          </p>
        ) : null}
      </QuickFormLayout>
      <PickerSheet
        visible={picker === 'category'}
        title="Category"
        selectedId={p.categoryId}
        options={p.categories.map((item) => ({
          id: item.id,
          label: item.name,
          icon: <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} />,
        }))}
        onSelect={p.onCategoryChange}
        onClose={() => setPicker(null)}
        empty="No categories yet."
        footer={
          p.onManageCategories ? (
            <Button
              variant="outline"
              onPress={() => {
                setPicker(null);
                p.onManageCategories!();
              }}
            >
              {p.categories.length ? 'Manage' : 'Create a category'}
            </Button>
          ) : null
        }
      >
        {p.onCreateCategory ? (
          <InlineCategoryCreate
            defaultKind={p.type === 'income' ? 'income' : 'expense'}
            onCreate={p.onCreateCategory}
            onCreated={(id) => {
              p.onCategoryChange(id);
              setPicker(null);
            }}
          />
        ) : null}
      </PickerSheet>
      <PickerSheet
        visible={picker === 'account' || picker === 'destination'}
        title={
          picker === 'destination'
            ? 'To account'
            : p.type === 'transfer'
              ? 'From account'
              : 'Account'
        }
        selectedId={picker === 'destination' ? p.destinationId : p.accountId}
        options={(picker === 'destination' ? destinations : p.accounts).map((item) => ({
          id: item.id,
          label: item.name,
          hint: item.currency,
          icon: <Wallet size={20} aria-hidden />,
        }))}
        onSelect={picker === 'destination' ? p.onDestinationChange : p.onAccountChange}
        onClose={() => setPicker(null)}
        empty={
          picker === 'destination' ? 'No other account uses this currency.' : 'No accounts yet.'
        }
        footer={
          p.onAddAccount ? (
            <Button
              variant="outline"
              onPress={() => {
                setPicker(null);
                p.onAddAccount!();
              }}
            >
              Add an account
            </Button>
          ) : null
        }
      >
        {p.onCreateAccount ? (
          <InlineAccountCreate
            defaultCurrency={itemCurrency || p.currency || 'USD'}
            lockedCurrency={picker === 'destination' ? account?.currency : undefined}
            currencies={p.currencies}
            onCreate={p.onCreateAccount}
            onCreated={(id) => {
              if (picker === 'destination') p.onDestinationChange(id);
              else p.onAccountChange(id);
              setPicker(null);
            }}
          />
        ) : null}
      </PickerSheet>
      <Sheet visible={picker === 'date'} title="Date" onClose={() => setPicker(null)}>
        <DateTimePicker value={p.occurredAt} showTime={p.hasTime} onChange={p.onDateChange} />
        <div className={s.sheetActions}>
          <Button
            variant="outline"
            aria-label={p.hasTime ? 'No time' : 'Add time'}
            onPress={() => p.onHasTimeChange(!p.hasTime)}
          >
            {p.hasTime ? 'No time' : '+ Time'}
          </Button>
          <Button onPress={() => setPicker(null)}>Done</Button>
        </div>
      </Sheet>
    </>
  );
}

function InlineCategoryCreate({
  defaultKind,
  onCreate,
  onCreated,
}: {
  defaultKind: QuickCategoryKind;
  onCreate: QuickCategoryCreateHandler;
  onCreated: (id: string) => void;
}) {
  const [kind, setKind] = React.useState<QuickCategoryKind>(defaultKind);
  const icons = quickCategoryIconsFor(kind);
  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState(icons[0]!.value);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setKind(defaultKind);
    setIcon(quickCategoryIconsFor(defaultKind)[0]!.value);
  }, [defaultKind]);

  const handleKindChange = (next: QuickCategoryKind) => {
    setKind(next);
    const nextIcons = quickCategoryIconsFor(next);
    if (!nextIcons.some((item) => item.value === icon)) setIcon(nextIcons[0]!.value);
  };

  const submit = async () => {
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a category name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const id = await onCreate({ name: trimmed, kind, icon });
      setName('');
      onCreated(id);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not create this category.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={s.quickCreate}>
      <div className={s.quickCreateHeader}>
        <p className={s.quickCreateTitle}>New category</p>
        <div role="radiogroup" aria-label="Category type" className={s.quickCreateKindToggle}>
          {(['expense', 'income'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={kind === option}
              disabled={saving}
              className={s.quickCreateKindBtn}
              onClick={() => handleKindChange(option)}
            >
              {option === 'expense' ? 'Expense' : 'Income'}
            </button>
          ))}
        </div>
      </div>
      <input
        className={`${s.input} ${s.quickCreateInput}`}
        aria-label="Category name"
        placeholder="Category name"
        value={name}
        maxLength={60}
        disabled={saving}
        onChange={(event) => {
          setName(event.currentTarget.value);
          if (error) setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void submit();
          }
        }}
      />
      <div role="radiogroup" aria-label="Category icon" className={s.quickCreateIcons}>
        {icons.map((item) => (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-label={item.label}
            aria-checked={icon === item.value}
            disabled={saving}
            className={s.quickCreateIconBtn}
            onClick={() => setIcon(item.value)}
          >
            <EntityIcon value={item.value} size={20} />
          </button>
        ))}
      </div>
      {error ? <InlineError text={error} /> : null}
      <Button
        onPress={() => {
          void submit();
        }}
        disabled={saving || !name.trim()}
      >
        {saving ? 'Creating…' : 'Create & select'}
      </Button>
    </div>
  );
}

function InlineAccountCreate({
  defaultCurrency,
  lockedCurrency,
  currencies,
  onCreate,
  onCreated,
}: {
  defaultCurrency: string;
  lockedCurrency?: string;
  currencies?: readonly string[];
  onCreate: QuickTransactionAccountCreateHandler;
  onCreated: (id: string) => void;
}) {
  const effectiveDefault = (lockedCurrency || defaultCurrency || 'USD').toUpperCase();
  const currencyOptions = React.useMemo(() => {
    const set = new Set<string>(currencies?.length ? currencies : [effectiveDefault]);
    set.add(effectiveDefault);
    return [...set];
  }, [currencies, effectiveDefault]);

  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<QuickTransactionAccountType>('bank');
  const [currency, setCurrency] = React.useState(effectiveDefault);
  const [openingBalance, setOpeningBalance] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCurrency(effectiveDefault);
  }, [effectiveDefault]);

  const submit = async () => {
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter an account name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const id = await onCreate({
        name: trimmed,
        type,
        currency: lockedCurrency || currency,
        openingBalance,
      });
      setName('');
      setOpeningBalance('');
      onCreated(id);
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not create this account.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={s.quickCreate}>
      <p className={s.quickCreateTitle}>New account</p>
      <input
        className={`${s.input} ${s.quickCreateInput}`}
        aria-label="Account name"
        placeholder="Account name"
        value={name}
        maxLength={80}
        disabled={saving}
        onChange={(event) => {
          setName(event.currentTarget.value);
          if (error) setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void submit();
          }
        }}
      />
      <div role="radiogroup" aria-label="Account type" className={s.quickCreateTypes}>
        {QUICK_TRANSACTION_ACCOUNT_TYPES.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={type === option.value}
            disabled={saving}
            className={s.quickCreateTypeChip}
            onClick={() => setType(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className={s.quickCreateRow}>
        <select
          aria-label="Account currency"
          className={s.quickCreateSelect}
          value={lockedCurrency || currency}
          disabled={saving || Boolean(lockedCurrency)}
          onChange={(event) => setCurrency(event.currentTarget.value)}
        >
          {currencyOptions.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
        <input
          className={`${s.input} ${s.quickCreateInput}`}
          aria-label="Opening balance"
          placeholder="Opening balance (optional)"
          inputMode="decimal"
          value={openingBalance}
          disabled={saving}
          onChange={(event) => {
            setOpeningBalance(event.currentTarget.value);
            if (error) setError(null);
          }}
        />
      </div>
      {error ? <InlineError text={error} /> : null}
      <Button
        onPress={() => {
          void submit();
        }}
        disabled={saving || !name.trim()}
      >
        {saving ? 'Creating…' : 'Create & select'}
      </Button>
    </div>
  );
}

function LinkLine({
  text,
  action,
  onPress,
}: {
  text: string;
  action: string;
  onPress?: () => void;
}) {
  return (
    <p className={s.error}>
      {text}{' '}
      {onPress ? (
        <button type="button" className={s.link} onClick={onPress}>
          {action}
        </button>
      ) : null}
    </p>
  );
}
