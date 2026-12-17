'use client';
import React, { useId } from 'react';
import {
  CalendarDays,
  ChartColumn,
  Check,
  Equal,
  HandCoins,
  ListPlus,
  Lock,
  NotebookPen,
  Paperclip,
  Percent,
  ReceiptText,
  SlidersHorizontal,
  Store,
  Tag,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { Button, Sheet, StatusPill, Switch } from '@finapp/ui/web';
import { formDateLabel } from '../datetime';
import type { AllocationTone, GroupExpenseMethod } from '../groupExpenseDraft';
import { formatMinorSafe } from '../money';
import {
  splitMethodMeta,
  useGroupExpenseFormViewModel,
  type GroupExpenseFormScreenProps,
} from '../useGroupExpenseFormViewModel';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import { PersonAvatar, Tile } from './GroupUI';
import { LineItemsEditor } from './LineItems';
import { QuickAccountSheet } from './QuickAccountSheet';
import { ReceiptReviewNotice } from './ReceiptScan';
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

export type {
  GroupExpenseAccountOption,
  GroupExpenseCategoryOption,
  GroupExpenseFormScreenProps,
  GroupExpenseGroupOption,
  GroupExpenseMemberOption,
  GroupExpenseMethod,
  GroupExpenseShare,
} from '../useGroupExpenseFormViewModel';

const splitMethodIcons: Record<GroupExpenseMethod, typeof Equal> = {
  equal: Equal,
  exact: SlidersHorizontal,
  percentage: Percent,
  shares: ChartColumn,
  itemized: ReceiptText,
};

export const splitMethods: readonly {
  value: GroupExpenseMethod;
  label: string;
  Icon: typeof Equal;
}[] = splitMethodMeta.map((item) => ({ ...item, Icon: splitMethodIcons[item.value] }));

export function allocationTone(tone: AllocationTone) {
  return tone === 'positive' ? 'income' : tone === 'warning' ? 'warning' : 'destructive';
}

export function GroupExpenseFormScreen(p: GroupExpenseFormScreenProps) {
  const titleErrorId = useId();
  const accountErrorId = useId();
  const splitErrorId = useId();
  const c = p.composer;
  const vm = useGroupExpenseFormViewModel(p);
  const {
    heading,
    blocked,
    blockedMessage,
    groupReady,
    selectedGroup,
    category,
    account,
    accountNeeded,
    methodMeta,
    flagged,
    showNote,
    showMerchant,
    err,
    people,
    shareOf,
    payerLabel,
    firstPayer,
    attachments,
    submitDisabled,
    submitLabel,
    sheet,
    setSheet,
    tried,
    toggleExtra,
    submit,
  } = vm;

  if (blocked) {
    return (
      <QuickFormLayout
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          !p.signedIn && p.onSignIn ? (
            <PrimaryAction label="Sign in" onPress={p.onSignIn} />
          ) : p.dataError && p.onRetry ? (
            <PrimaryAction label="Retry" onPress={p.onRetry} />
          ) : (
            <PrimaryAction label="Close" onPress={p.onBack} />
          )
        }
      >
        <p role={p.loading ? 'status' : 'alert'} className={s.muted}>
          {blockedMessage}
        </p>
      </QuickFormLayout>
    );
  }

  const MethodIcon = splitMethodIcons[methodMeta.value];
  const titleError = err('details');
  const paidError = err('paid');
  const splitError = err('split');
  const allocationError = splitError || paidError;
  const noAccountError = groupReady && !p.accountLocked && accountNeeded && !p.accounts.length;

  return (
    <>
      <QuickFormLayout
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={
          <>
            {p.offline ? <p className={s.warning}>Offline · syncs later</p> : null}
            {p.error ? <InlineError text={p.error} /> : null}
            {tried && groupReady && c.validation && !p.error ? (
              <InlineError text={c.validation} />
            ) : null}
            <PrimaryAction submit label={submitLabel} disabled={submitDisabled} />
          </>
        }
      >
        {p.onSwitchType && p.mode !== 'edit' ? (
          <TypeSegment
            value="split"
            types={['expense', 'income', 'transfer', 'split']}
            disabled={p.saving}
            onChange={(next) => {
              if (next !== 'split') p.onSwitchType?.(next);
            }}
          />
        ) : null}
        {p.receiptScan ? <div className={s.actions}>{p.receiptScan}</div> : null}
        {p.review ? <ReceiptReviewNotice review={p.review} onDismiss={p.onDismissReview} /> : null}
        {!p.fixedGroupId && !p.groups.length ? (
          <p className={s.muted}>
            No groups yet.{' '}
            {p.onCreateGroup ? (
              <button type="button" className={s.link} onClick={p.onCreateGroup}>
                Create a group
              </button>
            ) : null}
          </p>
        ) : null}
        <AmountRow
          currency={p.currency}
          value={c.amount}
          onChangeText={(value) => c.set('amount', value)}
          autoFocus={p.mode !== 'edit' && !c.amount}
          disabled={p.saving}
          flagged={flagged('amount') || flagged('currency')}
          error={err('amount')}
          total={
            c.itemize ? formatMinorSafe(c.draft.totalMinor ?? 0n, p.currency || 'INR') : undefined
          }
        />
        <input
          className={s.input}
          aria-label="Title"
          placeholder="Title"
          value={c.title}
          maxLength={120}
          disabled={p.saving}
          data-flagged={flagged('merchant') || undefined}
          data-invalid={titleError ? '' : undefined}
          aria-invalid={Boolean(titleError) || undefined}
          aria-describedby={titleError ? titleErrorId : undefined}
          onChange={(event) => c.set('title', event.currentTarget.value)}
        />
        {titleError ? <InlineError id={titleErrorId} text={titleError} /> : null}
        <ChipRow>
          <FieldChip
            label="Group"
            icon={
              <Tile icon={p.groupIcon ?? 'phosphor:UsersThree'} color={p.groupColor} size={22} />
            }
            value={groupReady ? (p.groupName ?? selectedGroup?.name) : undefined}
            placeholder="Choose group"
            invalid={!groupReady && p.groups.length > 0}
            disabled={p.saving}
            onPress={p.fixedGroupId ? undefined : () => setSheet('group')}
          />
          <FieldChip
            label="Paid by"
            icon={
              firstPayer ? (
                <PersonAvatar
                  name={firstPayer.name}
                  url={firstPayer.avatarUrl}
                  avatarId={firstPayer.avatarId}
                  size={22}
                />
              ) : (
                <HandCoins size={18} />
              )
            }
            value={payerLabel}
            placeholder="Paid by"
            invalid={Boolean(paidError)}
            aria-describedby={groupReady && paidError ? splitErrorId : undefined}
            disabled={!groupReady}
            onPress={() => setSheet('paid')}
          />
          <FieldChip
            label="Split"
            icon={<MethodIcon size={18} />}
            value={`${methodMeta.label} · ${c.participantIds.length}`}
            placeholder="Split"
            invalid={Boolean(splitError)}
            aria-describedby={groupReady && splitError ? splitErrorId : undefined}
            disabled={!groupReady}
            onPress={() => setSheet('split')}
          />
          {p.categories?.length ? (
            <FieldChip
              label="Category"
              icon={
                category?.icon ? <EntityIcon value={category.icon} size={18} /> : <Tag size={18} />
              }
              value={category?.name}
              placeholder="Category"
              onPress={() => setSheet('category')}
            />
          ) : null}
          {p.accountLocked ? (
            <FieldChip
              label="Account"
              icon={<Lock size={18} />}
              value="Creator's account"
              placeholder="Account"
              disabled
            />
          ) : !accountNeeded ? (
            <FieldChip
              label="Account"
              icon={<Wallet size={18} />}
              value="Not needed"
              placeholder="Account"
              disabled
            />
          ) : (
            <FieldChip
              label="Account"
              icon={<Wallet size={18} />}
              value={account?.name}
              placeholder="Account"
              invalid={groupReady && (!p.accounts.length || (tried && !account))}
              aria-describedby={noAccountError ? accountErrorId : undefined}
              disabled={!groupReady}
              onPress={() => setSheet('account')}
            />
          )}
          <FieldChip
            label="Date"
            icon={<CalendarDays size={18} />}
            value={formDateLabel(c.occurredAt, false)}
            placeholder="Date"
            flagged={flagged('occurredAt')}
            onPress={() => setSheet('date')}
          />
        </ChipRow>
        <ExtraTiles>
          {p.onAttach ? (
            <AttachButton
              icon={Paperclip}
              active={attachments.length > 0}
              disabled={p.saving}
              onAttach={p.onAttach}
            />
          ) : null}
          <ExtraTile
            label="Notes"
            icon={NotebookPen}
            active={showNote}
            onPress={() => toggleExtra('note')}
          />
          <ExtraTile
            label="Merchant"
            icon={Store}
            active={showMerchant}
            tone={flagged('merchant') && !showMerchant ? 'warning' : undefined}
            onPress={() => toggleExtra('merchant')}
          />
          <ExtraTile
            label="Items"
            icon={ListPlus}
            active={c.itemize}
            disabled={p.saving}
            onPress={() => c.setItemize(!c.itemize)}
          />
        </ExtraTiles>
        {noAccountError ? (
          <p id={accountErrorId} role="alert" className={s.error}>
            No {p.currency} account.
            {p.onCreateAccount ? (
              <>
                {' '}
                <button type="button" className={s.link} onClick={() => setSheet('new-account')}>
                  Add {p.currency} account
                </button>
              </>
            ) : null}
          </p>
        ) : null}
        {groupReady ? (
          <div className={s.stack} style={{ gap: 6 }}>
            <div className={s.members} role="group" aria-label="Shared with">
              {p.members.map((member) => {
                const included = c.participantIds.includes(member.userId);
                const share = shareOf(member.userId);
                return (
                  <button
                    key={member.userId}
                    type="button"
                    role="checkbox"
                    aria-checked={included}
                    aria-label={`${member.name}${included ? `, ${formatMinorSafe(share, p.currency)}` : ''}`}
                    className={s.member}
                    disabled={p.saving}
                    onClick={() => c.toggleParticipant(member.userId, !included)}
                  >
                    <span className={s.memberRing}>
                      <PersonAvatar
                        name={member.name}
                        url={member.avatarUrl}
                        avatarId={member.avatarId}
                        size={36}
                      />
                    </span>
                    <span>
                      {member.userId === p.currentUserId ? 'You' : member.name.split(' ')[0]}
                    </span>
                    <small>{included ? formatMinorSafe(share, p.currency) : '—'}</small>
                  </button>
                );
              })}
            </div>
            {c.draft.allocation.tone !== 'positive' && c.draft.totalMinor !== null ? (
              <span>
                <StatusPill
                  label={c.draft.allocation.label}
                  tone={allocationTone(c.draft.allocation.tone)}
                />
              </span>
            ) : null}
            {allocationError ? <InlineError id={splitErrorId} text={allocationError} /> : null}
          </div>
        ) : null}
        <AttachmentStrip
          items={attachments}
          onRemove={p.onRemoveAttachment}
          onOpen={p.onOpenAttachment}
        />
        {c.itemize ? (
          <LineItemsEditor
            rows={c.items}
            currency={p.currency}
            rowErrors={c.itemErrors}
            reviewIds={p.review?.itemIds}
            disabled={p.saving}
            onChange={c.setItems}
            people={c.method === 'itemized' ? people : undefined}
          />
        ) : null}
        {showMerchant ? (
          <input
            className={s.input}
            aria-label="Merchant"
            placeholder="Merchant"
            value={c.merchant}
            disabled={p.saving}
            data-flagged={flagged('merchant') || undefined}
            onChange={(event) => c.set('merchant', event.currentTarget.value)}
          />
        ) : null}
        {showNote ? (
          <textarea
            className={s.input}
            aria-label="Note"
            placeholder="Note"
            value={c.note}
            rows={2}
            disabled={p.saving}
            onChange={(event) => c.set('note', event.currentTarget.value)}
          />
        ) : null}
      </QuickFormLayout>

      <PickerSheet
        visible={sheet === 'group'}
        title="Group"
        selectedId={p.selectedGroupId}
        options={p.groups.map((group) => ({
          id: group.id,
          label: group.name,
          hint: group.currency,
          icon: <UsersRound size={20} aria-hidden />,
        }))}
        onSelect={(id) => p.onGroupChange?.(id)}
        onClose={() => setSheet(null)}
        empty="No groups yet."
        footer={
          p.onCreateGroup ? (
            <Button
              variant="outline"
              onPress={() => {
                setSheet(null);
                p.onCreateGroup!();
              }}
            >
              New group
            </Button>
          ) : null
        }
      />
      <PickerSheet
        visible={sheet === 'category'}
        title="Category"
        selectedId={c.categoryId}
        options={[{ id: '', name: 'None', icon: 'lucide:Tag' }, ...(p.categories ?? [])].map(
          (item) => ({
            id: item.id,
            label: item.name,
            icon: <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} />,
          }),
        )}
        onSelect={(id) => c.set('categoryId', id)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={sheet === 'account'}
        title="Account"
        selectedId={c.accountId}
        options={p.accounts.map((item) => ({
          id: item.id,
          label: item.name,
          hint: p.currency,
          icon: <Wallet size={20} aria-hidden />,
        }))}
        onSelect={(id) => c.set('accountId', id)}
        onClose={() => setSheet(null)}
        empty={`No account uses ${p.currency}.`}
        footer={
          p.onCreateAccount ? (
            <Button
              variant="outline"
              onPress={() => {
                setSheet('new-account');
              }}
            >
              New {p.currency} account
            </Button>
          ) : null
        }
      />
      {p.onCreateAccount ? (
        <QuickAccountSheet
          visible={sheet === 'new-account'}
          currency={p.currency}
          onClose={() => setSheet(null)}
          onCreateAccount={p.onCreateAccount}
          onCreated={(accountId) => c.set('accountId', accountId)}
        />
      ) : null}
      <Sheet visible={sheet === 'date'} title="Date" onClose={() => setSheet(null)}>
        <DateTimePicker value={c.occurredAt} onChange={(value) => c.set('occurredAt', value)} />
        <div className={s.sheetActions}>
          <Button onPress={() => setSheet(null)}>Done</Button>
        </div>
      </Sheet>
      <Sheet visible={sheet === 'paid'} title="Paid by" onClose={() => setSheet(null)}>
        <PaidEditor p={p} />
        <div className={s.sheetActions}>
          <Button onPress={() => setSheet(null)}>Done</Button>
        </div>
      </Sheet>
      <Sheet visible={sheet === 'split'} title="Split" onClose={() => setSheet(null)}>
        <SplitEditor p={p} />
        <div className={s.sheetActions}>
          <Button onPress={() => setSheet(null)}>Done</Button>
        </div>
      </Sheet>
    </>
  );
}

function PaidEditor({ p }: { p: GroupExpenseFormScreenProps }) {
  const c = p.composer;
  const multiple = c.payerIds.length > 1;
  return (
    <div className={s.stack}>
      <Switch
        label="Several people"
        value={multiple}
        onValueChange={(next) =>
          c.set(
            'payerIds',
            next
              ? c.payerIds
                  .concat(p.members.map((m) => m.userId).filter((id) => !c.payerIds.includes(id)))
                  .slice(0, 2)
              : c.payerIds.slice(0, 1),
          )
        }
      />
      <div className={s.list} role={multiple ? 'group' : 'radiogroup'} aria-label="Who paid">
        {p.members.map((member) => {
          const selected = c.payerIds.includes(member.userId);
          return (
            <div className={s.row} key={member.userId}>
              <button
                type="button"
                role={multiple ? 'checkbox' : 'radio'}
                aria-checked={selected}
                className={s.option}
                style={{ flex: 1, borderBottom: 0 }}
                onClick={() =>
                  multiple ? c.togglePayer(member.userId) : c.set('payerIds', [member.userId])
                }
              >
                <div style={{ flex: 'none', display: 'flex' }}>
                  <PersonAvatar
                    name={member.name}
                    url={member.avatarUrl}
                    avatarId={member.avatarId}
                    size={30}
                  />
                </div>
                <span>{member.name}</span>
                {selected && !multiple ? <Check size={18} aria-hidden /> : null}
              </button>
              {multiple && selected ? (
                <input
                  className={s.basis}
                  aria-label={`Amount ${member.name} paid`}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={c.payerAmounts[member.userId] ?? ''}
                  onChange={(event) => c.setPayerAmount(member.userId, event.currentTarget.value)}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <span>
        <StatusPill
          label={c.payerDraft.allocation.label}
          tone={allocationTone(c.payerDraft.allocation.tone)}
        />
      </span>
    </div>
  );
}

function SplitEditor({ p }: { p: GroupExpenseFormScreenProps }) {
  const c = p.composer;
  const allSelected =
    p.members.length > 0 && p.members.every((m) => c.participantIds.includes(m.userId));
  const shareOf = (id: string) => c.draft.preview.find((row) => row.userId === id)?.amountMinor;
  return (
    <div className={s.stack}>
      <div className={s.methods} role="radiogroup" aria-label="Split method">
        {splitMethods.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={c.method === value}
            className={s.method}
            disabled={p.saving}
            onClick={() => c.setMethod(value)}
          >
            <Icon size={18} aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className={s.row}>
        <strong className={s.rowName}>
          {c.participantIds.length}/{p.members.length}
        </strong>
        <Button
          size="sm"
          variant="ghost"
          disabled={p.saving || !p.members.length}
          onPress={() => c.setAllParticipants(allSelected ? [] : p.members.map((m) => m.userId))}
        >
          {allSelected ? 'Clear' : 'Everyone'}
        </Button>
      </div>
      {c.method === 'itemized' ? (
        <p className={s.muted}>Pick who had each item in the item list.</p>
      ) : null}
      <div className={s.list} style={{ maxHeight: 360 }}>
        {p.members.map((member) => {
          const included = c.participantIds.includes(member.userId);
          const name = member.name;
          return (
            <div className={s.row} key={member.userId}>
              <label className={s.row} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  aria-label={`Include ${name}`}
                  checked={included}
                  disabled={p.saving}
                  onChange={(event) =>
                    c.toggleParticipant(member.userId, event.currentTarget.checked)
                  }
                />
                <PersonAvatar
                  name={name}
                  url={member.avatarUrl}
                  avatarId={member.avatarId}
                  size={28}
                />
                <span className={s.rowName}>{name}</span>
              </label>
              {included && c.method !== 'equal' && c.method !== 'itemized' ? (
                <>
                  <input
                    className={s.basis}
                    aria-label={`${c.method === 'exact' ? 'Amount' : c.method === 'percentage' ? 'Percent' : 'Shares'} for ${name}`}
                    inputMode={c.method === 'shares' ? 'numeric' : 'decimal'}
                    placeholder={
                      c.method === 'percentage' ? '33.33' : c.method === 'shares' ? '1' : '0.00'
                    }
                    value={c.basis[member.userId] ?? ''}
                    disabled={p.saving}
                    onChange={(event) => c.setBasis(member.userId, event.currentTarget.value)}
                  />
                  {c.method === 'percentage' ? <span>%</span> : null}
                </>
              ) : null}
              <span className={s.rowAmount}>
                {included ? formatMinorSafe(shareOf(member.userId), p.currency) : '—'}
              </span>
            </div>
          );
        })}
      </div>
      <span>
        <StatusPill
          label={c.draft.allocation.label}
          tone={allocationTone(c.draft.allocation.tone)}
        />
      </span>
    </div>
  );
}
