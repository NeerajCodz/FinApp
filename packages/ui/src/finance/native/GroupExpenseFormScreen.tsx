import React from 'react';
import { ScrollView, View } from 'react-native';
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
} from 'lucide-react-native';
import {
  Button,
  Input,
  Sheet,
  StatusPill,
  Switch,
  Text,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { formatMinor } from '@convex/shared/money';
import { Pressable } from '../../native/Pressable';
import { withAlpha } from '../../tokens';
import { requiresPayerAccount, type GroupExpenseMethod } from '../groupExpenseDraft';
import type { ExpenseComposer } from '../useExpenseComposer';
import { DateTimePicker } from './DateTimePicker';
import { EntityIcon } from './EntityIconPicker';
import { GroupAvatar, GroupTile } from './GroupPrimitives';
import { allocationVisualTone } from './SplitVisuals';
import { LineItemsEditor } from './LineItems';
import { ReceiptReviewNotice, type ReceiptReview } from './ReceiptScan';
import {
  AmountRow,
  ChipRow,
  FieldChip,
  InlineError,
  PickerSheet,
  PrimaryAction,
  QuickFormHeader,
  QuickFormLayout,
  AttachButton,
  AttachmentStrip,
  ExtraTile,
  ExtraTiles,
  type AttachSource,
  type QuickAttachment,
  TypeSegment,
} from './QuickForm';
import { formDateLabel } from './TransactionFormScreen';

export type { GroupExpenseMethod } from '../groupExpenseDraft';
export type GroupExpenseGroupOption = { id: string; name: string; currency?: string };
export type GroupExpenseAccountOption = { id: string; name: string };
export type GroupExpenseMemberOption = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
};
export type GroupExpenseShare = { userId: string; amountMinor: bigint };
export type GroupExpenseCategoryOption = {
  id: string;
  name: string;
  icon?: string;
  color?: string;
};
export type GroupExpenseFormScreenProps = {
  signedIn: boolean;
  mode?: 'create' | 'edit';
  loading?: boolean;
  dataError?: string;
  unavailableMessage?: string;
  onRetry?: () => void;
  fixedGroupId?: string;
  groups: readonly GroupExpenseGroupOption[];
  selectedGroupId: string;
  groupName?: string;
  groupIcon?: string;
  groupColor?: string;
  currency: string;
  accounts: readonly GroupExpenseAccountOption[];
  /** The expense stays on its creator's account (an admin editing someone else's expense). */
  accountLocked?: boolean;
  categories?: readonly GroupExpenseCategoryOption[];
  members: readonly GroupExpenseMemberOption[];
  currentUserId?: string | null;
  composer: ExpenseComposer;
  /** Whether the payer can be changed (always enabled for group expense creation and editing). */
  payerEditable?: boolean;
  /** Offline: the change is saved on this device and syncs later. */
  offline?: boolean;
  error?: string;
  saving?: boolean;
  onGroupChange?: (id: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  onCreateGroup?: () => void;
  onSignIn?: () => void;
  /** Leaves the split for a personal expense / income / transfer (create mode). */
  onSwitchType?: (type: 'expense' | 'income' | 'transfer') => void;
  /** Opens a picker for a photo or file attachment; the Attach tile shows only with it. */
  onAttach?: (source: AttachSource) => void;
  /** Picked (pending) and attached files. */
  attachments?: readonly QuickAttachment[];
  onRemoveAttachment?: (key: string) => void;
  onOpenAttachment?: (item: QuickAttachment) => void;
  /** The "AI scan" button (receipt scan prefill). */
  receiptScan?: React.ReactNode;
  /** What a receipt scan was unsure about; highlights those fields. */
  review?: ReceiptReview | null;
  onDismissReview?: () => void;
};

type IconType = React.ComponentType<{ size?: number; color?: string }>;

export const splitMethods: readonly { value: GroupExpenseMethod; label: string; Icon: IconType }[] =
  [
    { value: 'equal', label: 'Equal', Icon: Equal },
    { value: 'exact', label: 'Exact', Icon: SlidersHorizontal },
    { value: 'percentage', label: 'Percent', Icon: Percent },
    { value: 'shares', label: 'Shares', Icon: ChartColumn },
    { value: 'itemized', label: 'By item', Icon: ReceiptText },
  ];

function money(value: bigint | null | undefined, currency: string): string {
  if (value === null || value === undefined) return '—';
  try {
    return formatMinor(value, currency);
  } catch {
    return value.toString();
  }
}

type SheetKind = 'group' | 'paid' | 'split' | 'category' | 'account' | 'date' | null;

export function GroupExpenseFormScreen(p: GroupExpenseFormScreenProps) {
  const { tokens } = useTheme();
  const c = p.composer;
  const [sheet, setSheet] = React.useState<SheetKind>(null);
  const [tried, setTried] = React.useState(false);
  const [extras, setExtras] = React.useState({ note: false, merchant: false });
  const heading = p.mode === 'edit' ? 'Edit' : 'New expense';
  const memberById = (id: string) => p.members.find((member) => member.userId === id);
  const nameOf = (id: string) =>
    id === p.currentUserId ? 'You' : (memberById(id)?.name ?? 'Member');

  if (!p.signedIn || p.loading || p.dataError || p.unavailableMessage) {
    const text = !p.signedIn
      ? 'Sign in to split an expense.'
      : p.loading
        ? 'Loading…'
        : (p.dataError ?? p.unavailableMessage ?? '');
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
        <Text accessibilityRole={p.loading ? undefined : 'alert'}>{text}</Text>
      </QuickFormLayout>
    );
  }

  const groupReady = Boolean(p.selectedGroupId);
  const selectedGroup = p.groups.find((group) => group.id === p.selectedGroupId);
  const category = p.categories?.find((item) => item.id === c.categoryId);
  const account = p.accounts.find((item) => item.id === c.accountId);
  const accountNeeded = requiresPayerAccount({
    payerIds: c.payerIds,
    payerAmounts: c.payerAmounts,
    currency: p.currency,
    currentUserId: p.currentUserId,
  });
  const method = splitMethods.find((item) => item.value === c.method) ?? splitMethods[0]!;
  const flagged = (field: ReceiptReview['fields'][number]) =>
    Boolean(p.review?.fields.includes(field));
  const showNote = extras.note || Boolean(c.note);
  const showMerchant = extras.merchant || Boolean(c.merchant);
  const err = (key: keyof ExpenseComposer['stepErrors']) =>
    tried && groupReady ? c.stepErrors[key] : '';
  const icon = (Icon: IconType, active = false) => (
    <Icon size={18} color={active ? tokens.primary : tokens.foregroundMuted} />
  );
  const people = c.participantIds.map((id) => ({
    userId: id,
    name: memberById(id)?.name ?? 'Member',
    avatarId: memberById(id)?.avatarId,
    avatarUrl: memberById(id)?.avatarUrl,
  }));
  const shareOf = (id: string) => c.draft.preview.find((row) => row.userId === id)?.amountMinor;
  const payerLabel =
    c.payerIds.length > 1 ? `${c.payerIds.length} payers` : nameOf(c.payerIds[0] ?? '');
  const firstPayer = memberById(c.payerIds[0] ?? '');

  const attachments = p.attachments ?? [];
  const footer = (
    <View style={{ gap: 8 }}>
      {p.offline ? (
        <Text style={{ color: tokens.warning, fontSize: 12, lineHeight: 16 }}>
          Offline · syncs later
        </Text>
      ) : null}
      {p.error ? <InlineError text={p.error} /> : null}
      {tried && groupReady && c.validation && !p.error ? <InlineError text={c.validation} /> : null}
      <PrimaryAction
        label={p.saving ? 'Saving…' : p.mode === 'edit' ? 'Review' : 'Add expense'}
        disabled={p.saving || !groupReady}
        onPress={() => {
          if (c.validation) setTried(true);
          else p.onSubmit();
        }}
      />
    </View>
  );

  return (
    <>
      <QuickFormLayout
        header={<QuickFormHeader title={heading} onClose={p.onBack} />}
        footer={footer}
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
        {p.receiptScan ? <View style={{ flexDirection: 'row' }}>{p.receiptScan}</View> : null}
        {p.review ? <ReceiptReviewNotice review={p.review} onDismiss={p.onDismissReview} /> : null}
        {!p.fixedGroupId && !p.groups.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ flex: 1, color: tokens.foregroundMuted }}>No groups yet.</Text>
            {p.onCreateGroup ? (
              <Button size="sm" variant="outline" onPress={p.onCreateGroup}>
                Create a group
              </Button>
            ) : null}
          </View>
        ) : null}
        <AmountRow
          currency={p.currency}
          value={c.amount}
          onChangeText={(value) => c.set('amount', value)}
          autoFocus={p.mode !== 'edit' && !c.amount}
          disabled={p.saving}
          flagged={flagged('amount') || flagged('currency')}
          error={err('amount')}
          total={c.itemize ? money(c.draft.totalMinor ?? 0n, p.currency || 'INR') : undefined}
        />
        <View style={{ gap: 4 }}>
          <Input
            accessibilityLabel="Title"
            placeholder="Title"
            value={c.title}
            onChangeText={(value) => c.set('title', value)}
            maxLength={120}
            editable={!p.saving}
            error={flagged('merchant') || Boolean(err('details'))}
            style={{ minHeight: 48, borderRadius: 12 }}
          />
          {err('details') ? <InlineError text={err('details')} /> : null}
        </View>
        <ChipRow>
          <FieldChip
            label="Group"
            icon={
              <GroupTile
                icon={p.groupIcon ?? 'phosphor:UsersThree'}
                color={p.groupColor ?? tokens.surfaceRaised}
                size={22}
              />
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
                <GroupAvatar
                  name={firstPayer.name}
                  avatarId={firstPayer.avatarId}
                  avatarUrl={firstPayer.avatarUrl}
                  size={22}
                />
              ) : (
                icon(HandCoins)
              )
            }
            value={payerLabel}
            placeholder="Paid by"
            invalid={Boolean(err('paid'))}
            disabled={!groupReady}
            onPress={() => setSheet('paid')}
          />
          <FieldChip
            label="Split"
            icon={icon(method.Icon)}
            value={`${method.label} · ${c.participantIds.length}`}
            placeholder="Split"
            invalid={Boolean(err('split'))}
            disabled={!groupReady}
            onPress={() => setSheet('split')}
          />
          {p.categories?.length ? (
            <FieldChip
              label="Category"
              icon={
                category?.icon ? (
                  <EntityIcon value={category.icon} size={18} color={tokens.foreground} />
                ) : (
                  icon(Tag)
                )
              }
              value={category?.name}
              placeholder="Category"
              onPress={() => setSheet('category')}
            />
          ) : null}
          {p.accountLocked ? (
            <FieldChip
              label="Account"
              icon={icon(Lock)}
              value="Creator's account"
              placeholder="Account"
              disabled
            />
          ) : !accountNeeded ? (
            <FieldChip
              label="Account"
              icon={icon(Wallet)}
              value="Not needed"
              placeholder="Account"
              disabled
            />
          ) : (
            <FieldChip
              label="Account"
              icon={icon(Wallet)}
              value={account?.name}
              placeholder="Account"
              invalid={groupReady && (!p.accounts.length || (tried && !account))}
              disabled={!groupReady}
              onPress={() => setSheet('account')}
            />
          )}
          <FieldChip
            label="Date"
            icon={icon(CalendarDays)}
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
            onPress={() => setExtras((x) => ({ ...x, note: !x.note }))}
          />
          <ExtraTile
            label="Merchant"
            icon={Store}
            active={showMerchant}
            tone={flagged('merchant') && !showMerchant ? 'warning' : undefined}
            onPress={() => setExtras((x) => ({ ...x, merchant: !x.merchant }))}
          />
          <ExtraTile
            label="Items"
            icon={ListPlus}
            active={c.itemize}
            disabled={p.saving}
            onPress={() => c.setItemize(!c.itemize)}
          />
        </ExtraTiles>
        {groupReady && !p.accountLocked && accountNeeded && !p.accounts.length ? (
          <InlineError text={`No ${p.currency} account.`} />
        ) : null}
        {groupReady ? (
          <MemberRow p={p} shareOf={shareOf} error={err('split') || err('paid')} />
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
          <Input
            accessibilityLabel="Merchant"
            placeholder="Merchant"
            value={c.merchant}
            onChangeText={(value) => c.set('merchant', value)}
            editable={!p.saving}
            error={flagged('merchant')}
            style={{ minHeight: 44, borderRadius: 12 }}
          />
        ) : null}
        {showNote ? (
          <Input
            accessibilityLabel="Note"
            placeholder="Note"
            value={c.note}
            onChangeText={(value) => c.set('note', value)}
            multiline
            editable={!p.saving}
            style={{ minHeight: 64, borderRadius: 12 }}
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
          icon: <UsersRound size={20} color={tokens.foregroundMuted} />,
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
            icon: (
              <View style={{ width: 28, alignItems: 'center' }}>
                <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} color={tokens.foreground} />
              </View>
            ),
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
          icon: <Wallet size={20} color={tokens.foregroundMuted} />,
        }))}
        onSelect={(id) => c.set('accountId', id)}
        onClose={() => setSheet(null)}
        empty={`No account uses ${p.currency}.`}
      />
      <Sheet visible={sheet === 'date'} title="Date" onClose={() => setSheet(null)}>
        <DateTimePicker value={c.occurredAt} onChange={(value) => c.set('occurredAt', value)} />
        <Button style={{ marginTop: 8 }} onPress={() => setSheet(null)}>
          Done
        </Button>
      </Sheet>
      <Sheet visible={sheet === 'paid'} title="Paid by" onClose={() => setSheet(null)}>
        <PaidEditor p={p} />
        <Button style={{ marginTop: 12 }} onPress={() => setSheet(null)}>
          Done
        </Button>
      </Sheet>
      <Sheet visible={sheet === 'split'} title="Split" onClose={() => setSheet(null)}>
        <SplitEditor p={p} />
        <Button style={{ marginTop: 12 }} onPress={() => setSheet(null)}>
          Done
        </Button>
      </Sheet>
    </>
  );
}

/** Avatars of every member with their share; tap to include or leave out. */
function MemberRow({
  p,
  shareOf,
  error,
}: {
  p: GroupExpenseFormScreenProps;
  shareOf: (id: string) => bigint | null | undefined;
  error?: string;
}) {
  const { tokens } = useTheme();
  const c = p.composer;
  return (
    <View style={{ gap: 6 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {p.members.map((member) => {
            const included = c.participantIds.includes(member.userId);
            const share = shareOf(member.userId);
            return (
              <Pressable
                key={member.userId}
                accessibilityRole="checkbox"
                accessibilityLabel={`${member.name}${included ? `, ${money(share, p.currency)}` : ''}`}
                accessibilityState={{ checked: included, disabled: p.saving }}
                disabled={p.saving}
                onPress={() => c.toggleParticipant(member.userId, !included)}
                style={{ width: 60, alignItems: 'center', gap: 3, opacity: included ? 1 : 0.45 }}
              >
                <View
                  style={{
                    padding: 2,
                    borderRadius: 24,
                    borderWidth: 2,
                    borderColor: included ? tokens.split : 'transparent',
                  }}
                >
                  <GroupAvatar
                    name={member.name}
                    avatarId={member.avatarId}
                    avatarUrl={member.avatarUrl}
                    size={36}
                  />
                </View>
                <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14 }}>
                  {member.userId === p.currentUserId ? 'You' : member.name.split(' ')[0]}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 11,
                    lineHeight: 14,
                    color: tokens.foregroundMuted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {included ? money(share, p.currency) : '—'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      {c.draft.allocation.tone !== 'positive' && c.draft.totalMinor !== null ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <StatusPill
            label={c.draft.allocation.label}
            tone={allocationVisualTone(c.draft.allocation.tone)}
          />
        </View>
      ) : null}
      {error ? <InlineError text={error} /> : null}
    </View>
  );
}

function PaidEditor({ p }: { p: GroupExpenseFormScreenProps }) {
  const { tokens } = useTheme();
  const c = p.composer;
  const multiple = c.payerIds.length > 1;
  return (
    <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 8 }}>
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
        {p.members.map((member) => {
          const selected = c.payerIds.includes(member.userId);
          return (
            <Pressable
              key={member.userId}
              accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityState={multiple ? { checked: selected } : { selected }}
              accessibilityLabel={`${member.name} paid`}
              disabled={p.saving}
              onPress={() =>
                multiple ? c.togglePayer(member.userId) : c.set('payerIds', [member.userId])
              }
              style={{
                minHeight: 52,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingHorizontal: 10,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: selected ? tokens.primary : tokens.borderSubtle,
                backgroundColor: selected ? withAlpha(tokens.primary, 0.08) : 'transparent',
              }}
            >
              <GroupAvatar
                name={member.name}
                avatarId={member.avatarId}
                avatarUrl={member.avatarUrl}
                size={30}
              />
              <Text numberOfLines={1} style={{ flex: 1 }}>
                {member.name}
              </Text>
              {multiple && selected ? (
                <Input
                  accessibilityLabel={`Amount ${member.name} paid`}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  value={c.payerAmounts[member.userId] ?? ''}
                  onChangeText={(value) => c.setPayerAmount(member.userId, value)}
                  style={{ width: 100, textAlign: 'right' }}
                />
              ) : selected ? (
                <Check size={18} color={tokens.primary} />
              ) : null}
            </Pressable>
          );
        })}
        <View style={{ alignSelf: 'flex-start' }}>
          <StatusPill
            label={c.payerDraft.allocation.label}
            tone={allocationVisualTone(c.payerDraft.allocation.tone)}
          />
        </View>
      </View>
    </ScrollView>
  );
}

function SplitEditor({ p }: { p: GroupExpenseFormScreenProps }) {
  const { tokens } = useTheme();
  const c = p.composer;
  const allSelected =
    p.members.length > 0 && p.members.every((m) => c.participantIds.includes(m.userId));
  const shareOf = (id: string) => c.draft.preview.find((row) => row.userId === id)?.amountMinor;
  return (
    <ScrollView style={{ maxHeight: 460 }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 10 }}>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 6 }}>
          {splitMethods.map(({ value, label, Icon }) => {
            const selected = c.method === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                disabled={p.saving}
                onPress={() => c.setMethod(value)}
                style={{
                  flex: 1,
                  minHeight: 54,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 3,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: selected ? tokens.split : tokens.borderSubtle,
                  backgroundColor: selected ? withAlpha(tokens.split, 0.12) : 'transparent',
                }}
              >
                <Icon size={18} color={selected ? tokens.split : tokens.foregroundMuted} />
                <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14 }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Typography variant="label" style={{ flex: 1 }}>
            {c.participantIds.length}/{p.members.length}
          </Typography>
          <Button
            size="sm"
            variant="ghost"
            disabled={p.saving || !p.members.length}
            onPress={() => c.setAllParticipants(allSelected ? [] : p.members.map((m) => m.userId))}
          >
            {allSelected ? 'Clear' : 'Everyone'}
          </Button>
        </View>
        {c.method === 'itemized' ? (
          <Typography variant="caption">Pick who had each item in the item list.</Typography>
        ) : null}
        {p.members.map((member) => {
          const included = c.participantIds.includes(member.userId);
          const name = member.name;
          return (
            <View
              key={member.userId}
              style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={`Include ${name}`}
                accessibilityState={{ checked: included }}
                disabled={p.saving}
                onPress={() => c.toggleParticipant(member.userId, !included)}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    borderWidth: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderColor: included ? tokens.split : tokens.border,
                    backgroundColor: included ? tokens.split : 'transparent',
                  }}
                >
                  {included ? <Check size={14} color={tokens.background} /> : null}
                </View>
                <GroupAvatar
                  name={name}
                  avatarId={member.avatarId}
                  avatarUrl={member.avatarUrl}
                  size={28}
                />
                <Text numberOfLines={1} style={{ flex: 1 }}>
                  {name}
                </Text>
              </Pressable>
              {included && c.method !== 'equal' && c.method !== 'itemized' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Input
                    accessibilityLabel={`${c.method === 'exact' ? 'Amount' : c.method === 'percentage' ? 'Percent' : 'Shares'} for ${name}`}
                    keyboardType={c.method === 'shares' ? 'number-pad' : 'decimal-pad'}
                    placeholder={
                      c.method === 'percentage' ? '33.33' : c.method === 'shares' ? '1' : '0.00'
                    }
                    value={c.basis[member.userId] ?? ''}
                    onChangeText={(value) => c.setBasis(member.userId, value)}
                    editable={!p.saving}
                    style={{ width: 76, textAlign: 'right' }}
                  />
                  {c.method === 'percentage' ? <Text>%</Text> : null}
                </View>
              ) : null}
              <Text
                style={{
                  minWidth: 64,
                  textAlign: 'right',
                  color: included ? tokens.foreground : tokens.foregroundMuted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {included ? money(shareOf(member.userId), p.currency) : '—'}
              </Text>
            </View>
          );
        })}
        <View style={{ alignSelf: 'flex-start' }}>
          <StatusPill
            label={c.draft.allocation.label}
            tone={allocationVisualTone(c.draft.allocation.tone)}
          />
        </View>
      </View>
    </ScrollView>
  );
}
