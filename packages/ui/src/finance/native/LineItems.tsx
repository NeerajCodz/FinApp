import React from 'react';
import { TextInput, View } from 'react-native';
import { Minus, Plus, X } from 'lucide-react-native';
import { Pressable } from '../../native/Pressable';
import { AvatarStack, IconTile, StatusPill, Text, Typography, useTheme } from '@finapp/ui/native';
import { withAlpha } from '../../tokens';
import {
  addLineItem,
  computeLineItems,
  formatLineAmount,
  itemSharers,
  lineItemsSummary,
  MAX_LINE_ITEM_TITLE,
  MAX_LINE_ITEMS,
  removeLineItem,
  stepLineItemQuantity,
  toggleItemParticipant,
  updateLineItem,
  type LineItemDraft,
  type LineItemView,
} from '../lineItems';
import { EntityIcon } from './EntityIconPicker';
import { GroupAvatar } from './GroupPrimitives';

export type LineItemPerson = {
  userId: string;
  name: string;
  avatarId?: string;
  avatarUrl?: string | null;
};

export type LineItemsEditorProps = {
  rows: readonly LineItemDraft[];
  currency: string;
  onChange: (rows: LineItemDraft[]) => void;
  /** Per-row problems from `computeLineItems`; computed here when omitted. */
  rowErrors?: readonly string[];
  /** People sharing the expense: small avatar toggles on every item ("who had this"). */
  people?: readonly LineItemPerson[];
  disabled?: boolean;
  /** Rows to highlight for review (e.g. lines a receipt scan was unsure about). */
  reviewIds?: readonly string[];
};

/** Compact bill: one row per item (name, qty, amount, remove), add rows and a summary. */
export function LineItemsEditor({
  rows,
  currency,
  onChange,
  rowErrors,
  people,
  disabled,
  reviewIds,
}: LineItemsEditorProps) {
  const { tokens } = useTheme();
  const parsed = computeLineItems(rows, currency);
  const errors = rowErrors ?? parsed.rowErrors;
  const summary = lineItemsSummary(rows, currency);
  const participantIds = people?.map((person) => person.userId) ?? [];
  const field = {
    minHeight: 36,
    paddingHorizontal: 8,
    paddingVertical: 0,
    borderRadius: 8,
    color: tokens.foreground,
    backgroundColor: tokens.surfaceSubtle,
    fontSize: 14,
  } as const;
  const divider = { borderTopWidth: 1, borderTopColor: tokens.borderSubtle } as const;
  const full = rows.length >= MAX_LINE_ITEMS;
  const line = (label: string, value: bigint, bold = false) => (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 16 }}>
      <Text
        style={{
          color: bold ? tokens.foreground : tokens.foregroundMuted,
          fontSize: bold ? 15 : 13,
          fontFamily: bold ? 'SpaceGrotesk_600SemiBold' : undefined,
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          minWidth: 90,
          textAlign: 'right',
          fontSize: bold ? 15 : 13,
          fontFamily: bold ? 'SpaceGrotesk_600SemiBold' : undefined,
          fontVariant: ['tabular-nums'],
          color: bold ? tokens.foreground : tokens.foregroundMuted,
        }}
      >
        {formatLineAmount(value, currency)}
      </Text>
    </View>
  );
  return (
    <View
      style={{
        borderRadius: 14,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.card,
        overflow: 'hidden',
      }}
    >
      {rows.map((row, index) => {
        const sharers = people ? itemSharers(row, participantIds) : [];
        // An untouched row isn't an error yet; flag it once the user starts filling it in.
        const untouched = !row.title.trim() && !row.amount.trim();
        const error = untouched ? '' : (errors[index] ?? '');
        const nobody = Boolean(people && !sharers.length);
        const review = Boolean(reviewIds?.includes(row.id));
        const warn = Boolean(error) || nobody || review;
        const qty = Number(row.quantity) || 1;
        return (
          <View
            key={row.id}
            style={[{ paddingHorizontal: 10, paddingVertical: 8, gap: 6 }, index ? divider : null]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TextInput
                accessibilityLabel={`Item ${index + 1} name`}
                placeholder="Item"
                placeholderTextColor={tokens.foregroundSubtle}
                value={row.title}
                maxLength={MAX_LINE_ITEM_TITLE}
                editable={!disabled}
                onChangeText={(title) => onChange(updateLineItem(rows, row.id, { title }))}
                style={{
                  ...field,
                  flex: 1,
                  borderWidth: 1,
                  borderColor: warn && !row.title.trim() ? tokens.warning : 'transparent',
                }}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <StepButton
                  label={`Less of item ${index + 1}`}
                  disabled={disabled || qty <= 1}
                  onPress={() => onChange(stepLineItemQuantity(rows, row.id, -1, currency))}
                >
                  <Minus size={14} color={tokens.foregroundMuted} />
                </StepButton>
                <Text
                  accessibilityLabel={`Quantity ${qty}`}
                  style={{ minWidth: 18, textAlign: 'center', fontSize: 13 }}
                >
                  {qty}
                </Text>
                <StepButton
                  label={`More of item ${index + 1}`}
                  disabled={disabled}
                  onPress={() => onChange(stepLineItemQuantity(rows, row.id, 1, currency))}
                >
                  <Plus size={14} color={tokens.foregroundMuted} />
                </StepButton>
              </View>
              <TextInput
                accessibilityLabel={`Item ${index + 1} amount in ${currency}`}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={tokens.foregroundSubtle}
                value={row.amount}
                editable={!disabled}
                onChangeText={(amount) => onChange(updateLineItem(rows, row.id, { amount }))}
                style={{
                  ...field,
                  width: 84,
                  textAlign: 'right',
                  fontVariant: ['tabular-nums'],
                  borderWidth: 1,
                  borderColor: warn && row.title.trim() ? tokens.warning : 'transparent',
                }}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove item ${index + 1}`}
                disabled={disabled}
                hitSlop={6}
                onPress={() => onChange(removeLineItem(rows, row.id))}
                style={{ width: 24, height: 36, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={16} color={tokens.foregroundMuted} />
              </Pressable>
            </View>
            {people?.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                {people.map((person) => {
                  const on = sharers.includes(person.userId);
                  return (
                    <Pressable
                      key={person.userId}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${person.name} had item ${index + 1}`}
                      accessibilityState={{ checked: on }}
                      disabled={disabled}
                      onPress={() =>
                        onChange(
                          rows.map((item) =>
                            item.id === row.id
                              ? toggleItemParticipant(item, person.userId, participantIds)
                              : item,
                          ),
                        )
                      }
                      style={{
                        padding: 1,
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: on ? tokens.split : 'transparent',
                        opacity: on ? 1 : 0.4,
                      }}
                    >
                      <GroupAvatar
                        name={person.name}
                        avatarId={person.avatarId}
                        avatarUrl={person.avatarUrl}
                        size={22}
                      />
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {error && error !== 'Add at least one item.' ? (
              <Text accessibilityRole="alert" style={{ color: tokens.warning, fontSize: 11 }}>
                {error}
              </Text>
            ) : nobody ? (
              <Text accessibilityRole="alert" style={{ color: tokens.warning, fontSize: 11 }}>
                Pick who had it.
              </Text>
            ) : null}
          </View>
        );
      })}
      <View
        style={[
          { flexDirection: 'row', gap: 16, paddingHorizontal: 10, minHeight: 40 },
          rows.length ? divider : null,
        ]}
      >
        <AddLink
          label="Add item"
          disabled={disabled || full}
          onPress={() => onChange(addLineItem(rows))}
        />
        <AddLink
          label="Tax / tip"
          disabled={disabled || full}
          onPress={() => onChange(addLineItem(rows, 'Tax / tip'))}
        />
      </View>
      <View
        style={[
          {
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 8,
            backgroundColor: withAlpha(tokens.foreground, 0.03),
          },
          divider,
        ]}
      >
        {summary.extrasMinor > 0n ? line('Subtotal', summary.subtotalMinor) : null}
        {summary.extrasMinor > 0n ? line('Tax & tip', summary.extrasMinor) : null}
        {line('Total', parsed.totalMinor, true)}
      </View>
    </View>
  );
}

function StepButton({
  label,
  onPress,
  disabled,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={{
        width: 22,
        height: 30,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.35 : 1,
      }}
    >
      {children}
    </Pressable>
  );
}

function AddLink({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Plus size={15} color={tokens.primary} />
      <Text style={{ color: tokens.primary, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export type LineItemsReceiptProps = {
  items: readonly (LineItemView & { sharers?: readonly string[] })[];
  currency: string;
  /** Resolves people for the "who shared it" stacks on an itemized group expense. */
  people?: readonly LineItemPerson[];
  /** Each person's total, shown under the items. */
  totals?: readonly { userId: string; amountMinor: bigint }[];
  title?: string;
};

/** Receipt-style breakdown of a transaction's items. */
export function LineItemsReceipt({
  items,
  currency,
  people,
  totals,
  title = 'Items',
}: LineItemsReceiptProps) {
  const { tokens } = useTheme();
  if (!items.length) return null;
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0n);
  const personFor = (id: string) => people?.find((person) => person.userId === id);
  return (
    <View
      style={{
        gap: 10,
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.surfaceRaised,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconTile tone="neutral" size={32}>
          <EntityIcon value="phosphor:Receipt" size={18} color={tokens.foregroundMuted} />
        </IconTile>
        <Typography variant="heading" style={{ flex: 1 }}>
          {title}
        </Typography>
        <StatusPill label={`${items.length} ${items.length === 1 ? 'item' : 'items'}`} />
      </View>
      {items.map((item) => {
        const sharers = item.sharers ?? [];
        return (
          <View key={item.id} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Typography variant="body">
                  {item.quantity && item.quantity > 1 ? `${item.quantity} × ` : ''}
                  {item.title}
                </Typography>
                {people && sharers.length > 0 && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <AvatarStack
                      size={20}
                      people={sharers.map((id) => {
                        const person = personFor(id);
                        return {
                          id,
                          name: person?.name ?? 'Member',
                          avatarId: person?.avatarId,
                          imageUrl: person?.avatarUrl ?? null,
                        };
                      })}
                    />
                    <Typography variant="caption" numberOfLines={1} style={{ flex: 1 }}>
                      {sharers.length === people.length
                        ? 'Everyone'
                        : sharers
                            .map((id) => personFor(id)?.name.split(' ')[0] ?? 'Member')
                            .join(', ')}
                    </Typography>
                  </View>
                )}
              </View>
              <Typography variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                {formatLineAmount(item.amountMinor, currency)}
              </Typography>
            </View>
          </View>
        );
      })}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingTop: 8,
          borderTopWidth: 1,
          borderStyle: 'dashed',
          borderTopColor: tokens.borderSubtle,
        }}
      >
        <Typography variant="label">Total</Typography>
        <Typography variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
          {formatLineAmount(total, currency)}
        </Typography>
      </View>
      {!!totals?.length && (
        <View style={{ gap: 6, paddingTop: 4 }}>
          <Typography variant="overline">Each person</Typography>
          {totals.map((row) => {
            const person = personFor(row.userId);
            return (
              <View
                key={row.userId}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <GroupAvatar
                  name={person?.name ?? 'Member'}
                  avatarId={person?.avatarId}
                  avatarUrl={person?.avatarUrl}
                  size={26}
                />
                <Typography variant="small" style={{ flex: 1 }}>
                  {person?.name ?? 'Member'}
                </Typography>
                <Typography variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatLineAmount(row.amountMinor, currency)}
                </Typography>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
