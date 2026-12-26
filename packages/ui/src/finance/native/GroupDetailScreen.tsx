import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, IconButton, ListSkeleton, Typography, useTheme } from '@finapp/ui/native';
import { ArrowLeft, ChatCircle, Gear } from '@finapp/ui/icons/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMinor } from '@convex/shared/money';
import { Pressable } from '../../native/Pressable';
import { space } from '../../tokens';
import { buildExpenseTimeline, dayLabel, type BalanceMap, type TimelineJoin } from '../groupSettle';
import type { GroupChatItem } from './GroupChatScreen';
import {
  useGroupDetailViewModel,
  type GroupDetailActivity,
  type GroupDetailFormerMember,
  type GroupDetailMember,
  type GroupDetailSettlement,
} from '../useGroupDetailViewModel';
import { GroupAvatar, GroupTile, type GroupMetadata } from './GroupPrimitives';
import {
  JoinedMarker,
  MemberBalanceBars,
  SettlementHistoryRow,
  SuggestedTransfers,
} from './GroupSettleParts';

export type {
  GroupDetailActivity,
  GroupDetailFormerMember,
  GroupDetailMember,
  GroupDetailSettlement,
} from '../useGroupDetailViewModel';
export type GroupChatPreview = {
  items: readonly GroupChatItem[];
  loading: boolean;
  canSend: boolean;
  connected: boolean;
  error?: string;
};
export type GroupDetailScreenProps = {
  group?: GroupMetadata & { name: string; currency: string; icon?: string; color?: string };
  loading: boolean;
  balanceStatus: 'loading' | 'unavailable' | 'ready';
  balanceMinor: bigint;
  balanceCurrency: string;
  balanceMeaning: string;
  balanceError?: string;
  canSettle: boolean;
  totalSpend?: string;
  owed?: string;
  owing?: string;
  /** Every member's net balance (positive: owed to them). */
  balances?: BalanceMap;
  meId?: string | null;
  members: readonly GroupDetailMember[];
  formerMembers?: readonly GroupDetailFormerMember[];
  /** Members who joined after earlier expenses, for the timeline markers. */
  joins?: readonly TimelineJoin[];
  /** Admin prompt: members who missed past expenses. */
  lateJoiners?: readonly { userId: string; name: string; missedCount: number }[];
  onIncludeLateJoiner?: (userId: string) => void;
  onDismissLateJoiner?: (userId: string) => void;
  activities: readonly GroupDetailActivity[];
  settlements: readonly GroupDetailSettlement[];
  settlementsLoading: boolean;
  settlementsError?: string;
  /** The latest messages, previewed here; the chat itself is its own screen. */
  chat: GroupChatPreview;
  onBack: () => void;
  onOpenChat: () => void;
  onOpenAnalytics: () => void;
  onOpenSettings: () => void;
  onOpenBalances: () => void;
  onOpenExpenses?: () => void;
  onSettle: () => void;
  onSettleWith?: (memberId: string) => void;
  /** Sends a payment reminder to a member who owes you. */
  onRemind?: (memberId: string) => void;
  onAddExpense: () => void;
  onOpenActivity: (id: string) => void;
  /** Opens a member's profile from the People chips (web twin). */
  onOpenPerson?: (username: string) => void;
  onRetry: () => void;
};

export function GroupDetailScreen(p: GroupDetailScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const { ready, people, transfers, allSettled, insights } = useGroupDetailViewModel({
    balanceStatus: p.balanceStatus,
    balanceError: p.balanceError,
    balances: p.balances,
    members: p.members,
    formerMembers: p.formerMembers,
    activities: p.activities,
    groupCurrency: p.group?.currency,
  });
  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: tokens.background }]}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: insets.top + space.sm,
          paddingBottom: insets.bottom + space.xxl,
          paddingLeft: insets.left + space.md,
          paddingRight: insets.right + space.md,
        },
      ]}
    >
      <View style={styles.row}>
        <IconButton label="Go back" variant="ghost" onPress={p.onBack} style={styles.iconTarget}>
          <ArrowLeft size={20} color={tokens.foreground} />
        </IconButton>
        {p.group ? <GroupTile icon={p.group.icon} color={p.group.color} size={36} /> : null}
        <View style={styles.identity}>
          <Typography variant="heading" numberOfLines={2} accessibilityRole="header">
            {p.group?.name ?? 'Group'}
          </Typography>
          {p.group ? (
            <Typography variant="caption">
              {p.members.length} member{p.members.length === 1 ? '' : 's'} · {p.group.currency}
            </Typography>
          ) : null}
        </View>
        {p.group ? (
          <IconButton
            label="Group settings"
            variant="ghost"
            onPress={p.onOpenSettings}
            style={styles.iconTarget}
          >
            <Gear size={20} color={tokens.foreground} />
          </IconButton>
        ) : null}
      </View>
      {p.loading ? (
        <ListSkeleton rows={4} />
      ) : !p.group ? (
        <DashboardSection title="Group unavailable">
          <Typography variant="small">This group is not saved on this device.</Typography>
          <Button variant="outline" onPress={p.onRetry} style={styles.start}>
            Retry
          </Button>
        </DashboardSection>
      ) : (
        <>
          <View style={[styles.summary, { borderColor: tokens.borderSubtle }]}>
            {ready ? (
              <BalanceSummary
                amount={p.balanceMinor}
                currency={p.balanceCurrency}
                meaning={p.balanceMeaning}
                totalSpend={p.totalSpend}
                owed={p.owed}
                owing={p.owing}
              />
            ) : p.balanceStatus === 'loading' ? (
              <Typography variant="small" accessibilityLiveRegion="polite">
                {'Loading balances…'}
              </Typography>
            ) : (
              <View style={styles.row}>
                <View style={styles.identity}>
                  <Typography variant="label">Balances unavailable</Typography>
                  <Typography variant="caption" accessibilityRole="alert">
                    {p.balanceError ?? 'Complete group balances could not be loaded.'}
                  </Typography>
                </View>
                <SectionAction onPress={p.onRetry}>Retry</SectionAction>
              </View>
            )}
            <View style={styles.actions}>
              <Button onPress={p.onAddExpense} style={styles.action}>
                Add expense
              </Button>
              {ready && p.canSettle ? (
                <Button variant="outline" onPress={p.onSettle} style={styles.action}>
                  Settle up
                </Button>
              ) : null}
              <IconButton
                label="Open group chat"
                variant="outline"
                onPress={p.onOpenChat}
                style={styles.iconTarget}
              >
                <ChatCircle size={20} color={tokens.primary} />
              </IconButton>
            </View>
          </View>

          {p.lateJoiners?.map((joiner) => (
            <View
              key={joiner.userId}
              style={[styles.section, { borderColor: tokens.borderSubtle }]}
            >
              <Typography variant="label">
                {joiner.name} joined after {joiner.missedCount} expense
                {joiner.missedCount === 1 ? '' : 's'}
              </Typography>
              <Typography variant="caption">
                They are not included in those expenses unless you add them.
              </Typography>
              <View style={styles.actions}>
                {p.onIncludeLateJoiner ? (
                  <Button
                    size="sm"
                    variant="outline"
                    style={styles.target}
                    onPress={() => p.onIncludeLateJoiner?.(joiner.userId)}
                  >
                    Include in past expenses
                  </Button>
                ) : null}
                {p.onDismissLateJoiner ? (
                  <SectionAction onPress={() => p.onDismissLateJoiner?.(joiner.userId)}>
                    Not now
                  </SectionAction>
                ) : null}
              </View>
            </View>
          ))}

          <DashboardSection
            title="Recent expenses"
            action={
              p.onOpenExpenses ? (
                <SectionAction onPress={p.onOpenExpenses}>All expenses</SectionAction>
              ) : undefined
            }
          >
            {p.activities.length ? (
              <RecentExpenses activities={p.activities} joins={p.joins} onOpen={p.onOpenActivity} />
            ) : (
              <Typography variant="small">No expenses recorded yet.</Typography>
            )}
          </DashboardSection>

          <RecentMessages chat={p.chat} onOpenChat={p.onOpenChat} />

          <DashboardSection
            title="Member balances"
            action={<SectionAction onPress={p.onOpenBalances}>All balances</SectionAction>}
          >
            {!ready ? (
              <Typography variant="small">
                {p.balanceStatus === 'loading'
                  ? 'Loading balances…'
                  : 'Complete balances unavailable.'}
              </Typography>
            ) : allSettled ? (
              <Typography variant="small">Everyone is settled up.</Typography>
            ) : p.balances ? (
              <>
                <MemberBalanceBars
                  balances={p.balances}
                  currency={p.balanceCurrency}
                  people={people}
                  meId={p.meId}
                  onPressMember={p.onSettleWith}
                />
                {transfers.length ? (
                  <View style={styles.stack}>
                    <Typography variant="label">Suggested transfers</Typography>
                    <SuggestedTransfers
                      transfers={transfers}
                      currency={p.balanceCurrency}
                      people={people}
                      meId={p.meId}
                      limit={3}
                      onRemind={
                        p.onRemind ? (transfer) => p.onRemind?.(transfer.fromUserId) : undefined
                      }
                      onSettle={
                        p.onSettleWith
                          ? (transfer) =>
                              p.onSettleWith?.(
                                transfer.fromUserId === p.meId
                                  ? transfer.toUserId
                                  : transfer.fromUserId,
                              )
                          : undefined
                      }
                    />
                  </View>
                ) : null}
              </>
            ) : null}
          </DashboardSection>

          <DashboardSection title="Recent settlements">
            {p.settlementsError ? (
              <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
                {p.settlementsError}
              </Typography>
            ) : p.settlementsLoading ? (
              <Typography variant="small" accessibilityLiveRegion="polite">
                Loading settlements…
              </Typography>
            ) : p.settlements.length ? (
              p.settlements.map((settlement) => (
                <View
                  key={settlement.id}
                  style={[styles.historyRow, { borderColor: tokens.borderSubtle }]}
                >
                  <SettlementHistoryRow
                    description={settlement.description}
                    amountMinor={settlement.amountMinor}
                    currency={settlement.currency}
                    date={settlement.date}
                    note={settlement.note}
                  />
                </View>
              ))
            ) : (
              <Typography variant="small">No payments recorded yet.</Typography>
            )}
          </DashboardSection>

          {insights.length ? (
            <DashboardSection
              title="Recent spend by category"
              action={<SectionAction onPress={p.onOpenAnalytics}>Analytics</SectionAction>}
            >
              {insights.map((insight) => (
                <View key={`${insight.currency}:${insight.category}`} style={styles.row}>
                  <GroupTile
                    icon={insight.icon ?? 'phosphor:ChartPie'}
                    color={insight.color ?? tokens.split}
                    size={30}
                  />
                  <Typography variant="small" style={styles.identity}>
                    {insight.category}
                  </Typography>
                  <View style={styles.trailing}>
                    <Typography variant="label" style={styles.amount}>
                      {formatMinor(insight.amount, insight.currency)}
                    </Typography>
                    <Typography variant="caption" style={styles.amount}>
                      {insight.percentage}%
                    </Typography>
                  </View>
                </View>
              ))}
            </DashboardSection>
          ) : null}

          {p.onOpenPerson && p.members.some((member) => member.username) ? (
            <DashboardSection title="People">
              <View style={styles.actions}>
                {p.members.map((member) => {
                  const username = member.username;
                  return username ? (
                    <Pressable
                      key={member.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${member.name}'s profile`}
                      onPress={() => p.onOpenPerson?.(username)}
                      style={({ pressed }) => [
                        styles.person,
                        { borderColor: tokens.borderSubtle },
                        pressed && styles.pressed,
                      ]}
                    >
                      <GroupAvatar
                        name={member.name}
                        avatarUrl={member.avatarUrl}
                        avatarId={member.avatarId}
                        size={28}
                      />
                      <Typography variant="small" style={styles.personName}>
                        {member.name}
                      </Typography>
                    </Pressable>
                  ) : null;
                })}
              </View>
            </DashboardSection>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function DashboardSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.section, { borderColor: tokens.borderSubtle }]}>
      <View style={styles.row}>
        <Typography variant="heading" accessibilityRole="header" style={styles.identity}>
          {title}
        </Typography>
        {action}
      </View>
      {children}
    </View>
  );
}

function SectionAction({ children, onPress }: { children: string; onPress: () => void }) {
  return (
    <Button variant="ghost" size="sm" style={styles.target} onPress={onPress}>
      {children}
    </Button>
  );
}

function BalanceSummary({
  amount,
  currency,
  meaning,
  totalSpend,
  owed,
  owing,
}: {
  amount: bigint;
  currency: string;
  meaning: string;
  totalSpend?: string;
  owed?: string;
  owing?: string;
}) {
  const { tokens } = useTheme();
  const formatted = formatMinor(amount < 0n ? -amount : amount, currency);
  const zero = amount === 0n ? formatted : formatMinor(0n, currency);
  const color = amount < 0n ? tokens.expense : amount > 0n ? tokens.income : tokens.foreground;
  return (
    <>
      <View style={styles.row}>
        <Typography variant="label" style={styles.identity}>
          {meaning}
        </Typography>
        <Typography variant="title" style={[styles.trailing, styles.amount, { color }]}>
          {formatted}
        </Typography>
      </View>
      {totalSpend ? <SummaryRow label="Total group spend" value={totalSpend} /> : null}
      {owed && owed !== (amount > 0n ? formatted : zero) ? (
        <SummaryRow label="Owed to you" value={owed} />
      ) : null}
      {owing && owing !== (amount < 0n ? formatted : zero) ? (
        <SummaryRow label="You owe" value={owing} />
      ) : null}
    </>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Typography variant="small" style={styles.identity}>
        {label}
      </Typography>
      <Typography variant="label" style={[styles.trailing, styles.amount]}>
        {value}
      </Typography>
    </View>
  );
}

function RecentExpenses({
  activities,
  joins,
  onOpen,
}: {
  activities: readonly GroupDetailActivity[];
  joins?: readonly TimelineJoin[];
  onOpen: (id: string) => void;
}) {
  const { tokens } = useTheme();
  const rows = useMemo(
    () =>
      buildExpenseTimeline(
        activities.map((activity) => ({
          ...activity,
          occurredAt: activity.occurredAt ?? 0,
        })),
        joins ?? [],
      ),
    [activities, joins],
  );
  return (
    <View>
      {rows.map((row) => {
        if (row.kind === 'joined') return <JoinedMarker key={row.key} members={row.members} />;
        if (row.kind === 'day') {
          return (
            <Typography
              key={row.key}
              variant="caption"
              accessibilityRole="header"
              style={styles.day}
            >
              {row.at ? dayLabel(row.at) : 'Date unavailable'}
            </Typography>
          );
        }
        const expense = row.expense;
        const amount = formatMinor(expense.amountMinor, expense.currency);
        const detail = [expense.category, expense.account].filter(Boolean).join(' · ');
        return (
          <Pressable
            key={row.key}
            accessibilityRole="button"
            accessibilityLabel={[expense.title, detail, expense.date, amount]
              .filter(Boolean)
              .join(', ')}
            onPress={() => onOpen(expense.id)}
            style={({ pressed }) => [
              styles.row,
              styles.historyRow,
              { borderColor: tokens.borderSubtle },
              pressed && styles.pressed,
            ]}
          >
            <GroupTile
              icon={expense.icon ?? 'phosphor:Receipt'}
              color={expense.color ?? tokens.split}
              size={32}
            />
            <View style={styles.identity}>
              <Typography variant="label" numberOfLines={1}>
                {expense.title}
              </Typography>
              {detail ? (
                <Typography variant="caption" numberOfLines={1}>
                  {detail}
                </Typography>
              ) : null}
            </View>
            <Typography variant="label" style={[styles.trailing, styles.amount]}>
              {amount}
            </Typography>
          </Pressable>
        );
      })}
    </View>
  );
}

/** What a preview row says for a message: its text, or what was shared. */
function groupChatPreviewText(item: GroupChatItem): string {
  if (item.text) return item.text;
  if (item.ai) return item.ai.status === 'error' ? 'FinAI couldn’t answer' : 'FinAI is replying…';
  if (item.audioUrl !== undefined) return 'Voice message';
  return item.attachmentUrl ? 'Shared a bill image' : 'Bill image no longer available';
}

/** Preview only the messages provided for this group. Chat remains on its own route. */
function RecentMessages({ chat, onOpenChat }: { chat: GroupChatPreview; onOpenChat: () => void }) {
  const { tokens } = useTheme();
  const messages = chat.items.filter((item) => item.kind === 'message').slice(-4);
  return (
    <DashboardSection
      title="Group chat"
      action={<SectionAction onPress={onOpenChat}>Open chat</SectionAction>}
    >
      {messages.length ? (
        <View>
          {messages.map((item) => {
            const name = item.ownMessage ? 'You' : (item.sender ?? (item.ai ? 'FinAI' : 'Member'));
            const preview = groupChatPreviewText(item);
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${name}: ${preview}. Open chat`}
                onPress={onOpenChat}
                style={({ pressed }) => [
                  styles.row,
                  styles.historyRow,
                  { borderColor: tokens.borderSubtle },
                  pressed && styles.pressed,
                ]}
              >
                <GroupAvatar
                  name={name}
                  avatarUrl={item.senderAvatarUrl}
                  avatarId={item.senderAvatarId}
                  size={30}
                />
                <View style={styles.identity}>
                  <Typography variant="label" numberOfLines={1}>
                    {name}
                  </Typography>
                  <Typography variant="caption" numberOfLines={1}>
                    {preview}
                  </Typography>
                </View>
                <Typography variant="caption" style={styles.trailing}>
                  {item.date}
                </Typography>
              </Pressable>
            );
          })}
        </View>
      ) : chat.loading ? (
        <Typography variant="small" accessibilityLiveRegion="polite">
          Loading messages…
        </Typography>
      ) : chat.error ? (
        <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {chat.error}
        </Typography>
      ) : (
        <Typography variant="small">
          {chat.canSend
            ? 'No messages yet.'
            : chat.connected
              ? 'Sync the group to load its messages.'
              : 'Connect and sync the group to load messages.'}
        </Typography>
      )}
    </DashboardSection>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  identity: { flex: 1, minWidth: 0, gap: space.xxs },
  target: { minHeight: 48, minWidth: 48 },
  iconTarget: { minWidth: 48, minHeight: 48 },
  start: { alignSelf: 'flex-start' },
  summary: {
    gap: space.sm,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stack: { gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  action: { flexGrow: 1, flexBasis: 106 },
  section: { gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.sm },
  trailing: { maxWidth: '58%', textAlign: 'right' },
  amount: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  day: { paddingTop: space.sm, paddingBottom: space.xs },
  historyRow: {
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  person: {
    minHeight: 48,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: space.sm,
  },
  personName: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
});
