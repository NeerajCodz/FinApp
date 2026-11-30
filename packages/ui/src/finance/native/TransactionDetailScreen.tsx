import React from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Copy } from 'lucide-react-native';
import { ArrowLeft, NotePencil } from '@finapp/ui/icons/native';
import { Button, Text, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@convex/shared/money';
import { Pressable } from '../../native/Pressable';
import { signedMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import { TransactionCards, type TransactionTableItem } from './TransactionsScreen';
import type { SemanticType, TransactionType } from '../types';
import { LineItemsReceipt } from './LineItems';
import { AttachmentStrip, type QuickAttachment } from './QuickForm';
import type { LineItemView } from '../lineItems';

export type TransactionDetailScreenProps = {
  title: string;
  amountMinor: bigint;
  currency: string;
  type: TransactionType;
  semanticType: SemanticType;
  status?: string;
  category: string;
  categoryIcon?: string;
  account: string;
  destination?: string;
  date: string;
  merchant?: string;
  note?: string;
  loading?: boolean;
  error?: string | null;
  unavailable?: boolean;
  referenceId?: string;
  missingId?: boolean;
  canEdit?: boolean;
  canDuplicate?: boolean;
  canDelete?: boolean;
  deletePending?: boolean;
  actionError?: string | null;
  onBack: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onRetry?: () => void;
  relatedTransactions?: readonly TransactionTableItem[];
  onOpenTransaction?: (id: string) => void;
  tags?: readonly string[];
  /** Line items, shown as a receipt-style breakdown. */
  items?: readonly LineItemView[];
  /** Files attached to the transaction; thumbnails open the file. */
  attachments?: readonly QuickAttachment[];
  onOpenAttachment?: (item: QuickAttachment) => void;
};

export function TransactionDetailScreen(props: TransactionDetailScreenProps) {
  const {
    title,
    amountMinor,
    currency,
    type,
    semanticType,
    status,
    category,
    categoryIcon,
    account,
    destination,
    date,
    merchant,
    note,
    loading = false,
    error,
    unavailable = false,
    missingId = false,
    canEdit = false,
    canDuplicate = false,
    canDelete = false,
    deletePending = false,
    onBack,
    onEdit,
    onDuplicate,
    onDelete,
    actionError,
    onRetry,
  } = props;
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const contentStyle = {
    paddingHorizontal: 20,
    paddingTop: insets.top + 12,
    paddingBottom: insets.bottom + 32,
    gap: 16,
  } as const;
  const panel = {
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    borderRadius: 12,
    backgroundColor: tokens.surfaceRaised,
    padding: 16,
  } as const;
  const notePanel = {
    gap: 10,
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.surfaceSubtle,
  } as const;
  const muted = { color: tokens.foregroundMuted, fontSize: 15, lineHeight: 21 } as const;
  const sectionTitle = (text: string) => (
    <Text
      accessibilityRole="header"
      style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 22, lineHeight: 28 }}
    >
      {text}
    </Text>
  );
  const backLink = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back to transactions"
      onPress={onBack}
      hitSlop={8}
      style={{
        alignSelf: 'flex-start',
        minHeight: 36,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <ArrowLeft size={17} color={tokens.foregroundMuted} />
      <Text style={{ color: tokens.foregroundMuted }}>Back to transactions</Text>
    </Pressable>
  );
  const chip = (children: React.ReactNode, key: string) => (
    <View
      key={key}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: tokens.surfaceRaised,
      }}
    >
      {children}
    </View>
  );
  if (loading)
    return (
      <View style={{ flex: 1, backgroundColor: tokens.background, ...contentStyle }}>
        <Text>Loading transaction…</Text>
      </View>
    );
  if (error || unavailable || missingId)
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={contentStyle}
      >
        {backLink}
        <View style={{ ...panel, gap: 10 }}>
          {sectionTitle(missingId && !error ? 'Missing transaction ID' : 'Transaction unavailable')}
          <Text
            accessibilityRole={error ? 'alert' : undefined}
            style={error ? { color: tokens.expense } : muted}
          >
            {error || 'Choose an available transaction from your saved activity.'}
          </Text>
          {!!error && !!onRetry && (
            <Button variant="outline" onPress={onRetry} style={{ alignSelf: 'flex-start' }}>
              Try again
            </Button>
          )}
        </View>
      </ScrollView>
    );
  const details = [
    ['Category', category],
    ['Account', account],
    ...(destination ? [['Destination', destination]] : []),
    ['Date & time', date],
    ['Status', status ?? 'Saved'],
    ...(props.referenceId ? [['Reference ID', props.referenceId]] : []),
    ...(props.tags?.length ? [['Tags', props.tags.join(' · ')]] : []),
    ...(note ? [['Notes', note]] : []),
    ...(merchant ? [['Merchant / Payee', merchant]] : []),
  ];
  const amountColor = type === 'income' || type === 'refund' ? tokens.income : tokens.expense;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={contentStyle}
    >
      {backLink}
      <View style={{ ...panel, gap: 20 }}>
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20 }}>
            <View
              style={{
                width: 96,
                height: 96,
                borderRadius: 20,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  backgroundColor: tokens.primary,
                  opacity: 0.1,
                }}
              />
              <View style={{ transform: [{ scale: 1.6 }] }}>
                <CategoryIcon label={category} icon={categoryIcon} />
              </View>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
              <Text
                accessibilityRole="header"
                style={{ fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 28, lineHeight: 32 }}
              >
                {title}
              </Text>
              <Text style={muted}>{note || merchant || category}</Text>
            </View>
          </View>
          <View>
            <Text
              accessibilityLabel={`Amount ${formatMinor(signedMinor(amountMinor, type), currency)}`}
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{
                marginTop: 18,
                marginBottom: 8,
                color: amountColor,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 40,
                lineHeight: 46,
                letterSpacing: -1,
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatMinor(signedMinor(amountMinor, type), currency)}
            </Text>
            <Text style={muted}>{date}</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {canEdit && !!onEdit && (
              <Button variant="outline" onPress={onEdit}>
                <NotePencil size={17} color={tokens.foreground} /> Edit
              </Button>
            )}
            {canDuplicate && !!onDuplicate && (
              <Button variant="outline" onPress={onDuplicate}>
                <Copy size={17} color={tokens.foreground} /> Duplicate
              </Button>
            )}
            {canDelete && !!onDelete && (
              <Button variant="destructive" disabled={deletePending} onPress={onDelete}>
                {deletePending ? 'Deleting…' : 'Delete transaction'}
              </Button>
            )}
          </View>
          {!!actionError && (
            <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
              {actionError}
            </Text>
          )}
          {!!note && (
            <View style={notePanel}>
              <Text style={{ fontFamily: 'Manrope_600SemiBold', fontSize: 16 }}>
                Transaction notes
              </Text>
              <Text style={{ fontSize: 14 }}>{note}</Text>
            </View>
          )}
          <View style={notePanel}>
            <Text style={{ fontFamily: 'Manrope_600SemiBold', fontSize: 16 }}>
              Transaction metadata
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {chip(
                <>
                  <View style={{ transform: [{ scale: 0.7 }], margin: -6 }}>
                    <CategoryIcon label={category} icon={categoryIcon} />
                  </View>
                  <Text style={{ fontSize: 14 }}>{category}</Text>
                </>,
                'category',
              )}
              {chip(
                <Text style={{ fontSize: 14 }}>
                  {semanticType === 'split' ? 'Split expense' : semanticType}
                </Text>,
                'type',
              )}
            </View>
          </View>
        </View>
        <View style={{ ...notePanel, gap: 0, paddingVertical: 4 }}>
          {details.map(([label, value], index) => (
            <View
              key={label}
              style={{
                flexDirection: 'row',
                gap: 12,
                paddingVertical: 12,
                borderBottomWidth: index === details.length - 1 ? 0 : 1,
                borderBottomColor: tokens.borderSubtle,
              }}
            >
              <Text style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 14 }}>{label}</Text>
              <Text selectable style={{ flex: 1.7, fontSize: 14 }}>
                {value}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {!!props.items?.length && <LineItemsReceipt items={props.items} currency={currency} />}
      {props.attachments?.length ? (
        <AttachmentStrip items={props.attachments} onOpen={props.onOpenAttachment} />
      ) : null}
      <View style={panel}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 14,
            marginBottom: 16,
          }}
        >
          <View style={{ flex: 1, minWidth: 200, gap: 5 }}>
            {sectionTitle('Related transactions')}
            <Text style={muted}>Other transactions from this merchant or in this category.</Text>
          </View>
          <Button variant="ghost" onPress={onBack}>
            View all
          </Button>
        </View>
        <TransactionCards
          items={props.relatedTransactions ?? []}
          onSelect={props.onOpenTransaction}
        />
      </View>
    </ScrollView>
  );
}
