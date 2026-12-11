import React from 'react';
import { ScrollView, View } from 'react-native';
import {
  AlertDialog,
  AvatarStack,
  Button,
  FadeIn,
  HeroCard,
  IconTile,
  ListSkeleton,
  StatusPill,
  toneColor,
  Typography,
  useTheme,
  type VisualTone,
} from '@finapp/ui/native';
import { Illustration } from '@finapp/ui/illustrations';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMinorSafe } from '../money';
import {
  formatHistoryChangePill,
  formatHistoryEventView,
  useGroupExpenseDetailViewModel,
  type ExpenseHistoryState,
  type GroupExpenseDetailScreenProps,
} from '../useGroupExpenseDetailViewModel';
import { EntityIcon } from './EntityIconPicker';
import { GroupHeading, GroupPanel } from './GroupPrimitives';
import { MemberShareRow } from './SplitVisuals';
import { LineItemsReceipt } from './LineItems';

export type {
  ExpenseHistoryEvent,
  ExpenseHistoryState,
  ExpensePerson,
  ExpenseShareView,
  GroupExpenseDetailScreenProps,
} from '../useGroupExpenseDetailViewModel';

export function GroupExpenseDetailScreen(p: GroupExpenseDetailScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    avatarPeople,
    sharedByLabel,
    receiptItems,
    deleteDescription,
    shareStatusOf,
    confirming,
    setConfirming,
  } = useGroupExpenseDetailViewModel(p);
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 32,
        gap: 16,
      }}
    >
      <GroupHeading title="Shared expense" subtitle={p.groupName} onBack={p.onBack} />
      {p.loading ? (
        <ListSkeleton rows={4} />
      ) : p.unavailable ? (
        <GroupPanel>
          <Illustration scene="error" size={150} />
          <Typography accessibilityRole="alert">{p.unavailable}</Typography>
        </GroupPanel>
      ) : (
        <>
          <FadeIn>
            <HeroCard tone="split">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, gap: 6 }}>
                  <Typography variant="overline" style={{ color: tokens.split }}>
                    {p.category ?? 'Split expense'}
                  </Typography>
                  <Typography variant="title">{p.title}</Typography>
                  <Typography variant="display" style={{ fontVariant: ['tabular-nums'] }}>
                    {formatMinorSafe(p.amountMinor, p.currency)}
                  </Typography>
                  <Typography variant="caption">
                    {p.date}
                    {p.merchant ? ` · ${p.merchant}` : ''}
                  </Typography>
                </View>
                <Illustration scene="splitBill" size={112} backdrop={false} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <AvatarStack people={avatarPeople} />
                <Typography variant="caption" style={{ flex: 1 }}>
                  {sharedByLabel}
                </Typography>
                {p.pendingSync && <StatusPill label="Waiting to sync" tone="warning" />}
              </View>
            </HeroCard>
          </FadeIn>

          <FadeIn index={1}>
            <GroupPanel>
              <SectionTitle icon="phosphor:HandCoins" tone="income" title="Who paid" />
              {p.payers.map((payer) => (
                <MemberShareRow
                  key={payer.userId}
                  name={payer.name}
                  avatarId={payer.avatarId}
                  avatarUrl={payer.avatarUrl}
                  detail="Paid"
                  amount={formatMinorSafe(payer.amountMinor, p.currency)}
                />
              ))}
            </GroupPanel>
          </FadeIn>

          <FadeIn index={2}>
            <GroupPanel>
              <SectionTitle
                icon="phosphor:ChartPieSlice"
                tone="split"
                title="Each person's share"
              />
              {p.shares.map((share) => (
                <MemberShareRow
                  key={share.userId}
                  name={share.name}
                  avatarId={share.avatarId}
                  avatarUrl={share.avatarUrl}
                  amount={formatMinorSafe(share.amountMinor, p.currency)}
                  status={shareStatusOf(share)}
                />
              ))}
              {p.note ? (
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                  <EntityIcon value="phosphor:Note" size={18} color={tokens.foregroundMuted} />
                  <Typography variant="small" style={{ flex: 1 }}>
                    {p.note}
                  </Typography>
                </View>
              ) : null}
            </GroupPanel>
          </FadeIn>

          {!!p.items?.length && (
            <FadeIn index={2}>
              <LineItemsReceipt
                title={p.itemized ? 'Who had what' : 'Items'}
                currency={p.currency}
                items={receiptItems}
                people={p.itemized ? p.shares : undefined}
              />
            </FadeIn>
          )}

          {p.canManage ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button style={{ flex: 1 }} onPress={p.onEdit} disabled={p.deleting}>
                Edit
              </Button>
              <Button
                style={{ flex: 1 }}
                variant="destructive"
                disabled={p.deleting}
                onPress={() => setConfirming(true)}
              >
                {p.deleting ? 'Deleting…' : 'Delete'}
              </Button>
            </View>
          ) : p.manageHint ? (
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <EntityIcon value="phosphor:Lock" size={16} color={tokens.foregroundMuted} />
              <Typography variant="caption" style={{ flex: 1 }}>
                {p.manageHint}
              </Typography>
            </View>
          ) : null}

          <FadeIn index={3}>
            <GroupPanel>
              <SectionTitle icon="phosphor:ClockCounterClockwise" tone="accent" title="History" />
              <HistoryTimeline history={p.history} currency={p.currency} />
            </GroupPanel>
          </FadeIn>

          {!!p.onOpenGroup && (
            <Button variant="outline" onPress={p.onOpenGroup}>
              Open group
            </Button>
          )}
        </>
      )}
      <AlertDialog
        visible={confirming}
        onClose={() => setConfirming(false)}
        title="Delete this expense?"
        description={deleteDescription}
        confirmLabel="Delete expense"
        destructive
        onConfirm={p.onDelete}
      />
    </ScrollView>
  );
}

function SectionTitle({ icon, tone, title }: { icon: string; tone: VisualTone; title: string }) {
  const { tokens } = useTheme();
  const color = toneColor(tokens, tone);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <IconTile tone={tone} size={34}>
        <EntityIcon value={icon} size={18} color={color} />
      </IconTile>
      <Typography variant="heading">{title}</Typography>
    </View>
  );
}

function HistoryTimeline({
  history,
  currency,
}: {
  history: ExpenseHistoryState;
  currency: string;
}) {
  const { tokens } = useTheme();
  if (history.status === 'loading') return <ListSkeleton rows={2} />;
  if (history.status === 'offline' || !history.events.length)
    return (
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Illustration scene={history.status === 'offline' ? 'offline' : 'history'} size={130} />
        <Typography variant="small" style={{ textAlign: 'center' }}>
          {history.status === 'offline'
            ? 'History appears when you are back online.'
            : 'No changes recorded yet.'}
        </Typography>
      </View>
    );
  return (
    <View>
      {history.events.map((event, index) => {
        const view = formatHistoryEventView(event.kind);
        const color = toneColor(tokens, view.tone);
        const last = index === history.events.length - 1;
        return (
          <View key={event.id} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ alignItems: 'center' }}>
              <IconTile tone={view.tone} size={32}>
                <EntityIcon value={view.icon} size={16} color={color} />
              </IconTile>
              {!last && (
                <View style={{ width: 2, flex: 1, backgroundColor: tokens.borderSubtle }} />
              )}
            </View>
            <View style={{ flex: 1, gap: 4, paddingBottom: last ? 0 : 16 }}>
              <Typography variant="label">
                {event.actorName} {view.verb}
              </Typography>
              <Typography variant="caption">
                {new Date(event.createdAt).toLocaleString()} · {event.summary}
              </Typography>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {event.changes.map((change) => {
                  const pill = formatHistoryChangePill(change, currency);
                  return <StatusPill key={change.name} label={pill.label} tone={pill.tone} />;
                })}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
