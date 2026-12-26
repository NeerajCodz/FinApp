'use client';
import React from 'react';
import { Button, ListSkeleton, useTheme } from '@finapp/ui/web';
import { ChartBar, ChatCircle, Gear, Plus } from '@phosphor-icons/react';
import { formatMinor } from '@convex/shared/money';
import type { GroupChatScreenProps } from './GroupChatScreen';
import { GroupPage, Crumb, Tile, PersonAvatar, s } from './GroupUI';
import type { BalanceMap, TimelineJoin } from '../groupSettle';
import {
  useGroupDetailViewModel,
  type GroupDetailActivity,
  type GroupDetailFormerMember,
  type GroupDetailMember,
  type GroupDetailSettlement,
} from '../useGroupDetailViewModel';
import {
  GroupExpenseTimeline,
  LateJoinerBanner,
  MemberBalanceBars,
  SectionTitle,
  SettlementHistoryRow,
  SuggestedTransfers,
  settleStyles,
} from './GroupSettleParts';

export type {
  GroupDetailActivity,
  GroupDetailFormerMember,
  GroupDetailMember,
  GroupDetailSettlement,
} from '../useGroupDetailViewModel';
export type GroupDetailScreenProps = {
  group: { name: string; currency: string; icon?: string; color?: string };
  canSettle: boolean;
  balanceStatus: 'loading' | 'unavailable' | 'ready';
  balanceMinor: bigint;
  balanceMeaning: string;
  balanceError?: string;
  /** Every member's net balance (positive: owed to them). */
  balances?: BalanceMap;
  meId?: string | null;
  members: readonly GroupDetailMember[];
  formerMembers?: readonly GroupDetailFormerMember[];
  joins?: readonly TimelineJoin[];
  lateJoiners?: readonly { userId: string; name: string; missedCount: number }[];
  onIncludeLateJoiner?: (userId: string) => void;
  onDismissLateJoiner?: (userId: string) => void;
  activities: readonly GroupDetailActivity[];
  activitiesLoading?: boolean;
  settlements: readonly GroupDetailSettlement[];
  chat: GroupChatScreenProps;
  totalSpend?: string;
  owed?: string;
  owing?: string;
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
  onOpenPerson: (username: string) => void;
  onOpenActivity: (id: string) => void;
  onRetry?: () => void;
};
export function GroupDetailScreen(p: GroupDetailScreenProps) {
  const { tokens } = useTheme();
  const colors = [
    tokens.chart.volt,
    tokens.chart.yellow,
    tokens.chart.blue,
    tokens.chart.violet,
    tokens.chart.pink,
  ];
  const currency = p.group.currency;
  const {
    ready,
    pendingLabel: pending,
    people,
    transfers,
    allSettled,
    currencyInsights,
    shownTotal,
  } = useGroupDetailViewModel({
    balanceStatus: p.balanceStatus,
    balanceError: p.balanceError,
    balances: p.balances,
    members: p.members,
    formerMembers: p.formerMembers,
    activities: p.activities,
    groupCurrency: currency,
  });
  let angle = 0;
  const stops = currencyInsights.map((insight, index) => {
    const start = angle;
    angle += shownTotal > 0n ? Number((insight.amount * 10000n) / shownTotal) / 100 : 0;
    return `${colors[index % colors.length]} ${start}% ${angle}%`;
  });
  const messages = p.chat.items.filter((item) => item.kind === 'message').slice(-4);
  const name = p.group.name.trim() || 'Group';
  return (
    <GroupPage>
      <Crumb onBack={p.onBack} current="Overview" />
      <header className={s.workspaceHeader}>
        <div className={s.groupHeading}>
          <Tile icon={p.group.icon} color={p.group.color} size={48} />
          <div>
            <h1>{name}</h1>
            <p className={s.muted}>
              {p.members.length} {p.members.length === 1 ? 'member' : 'members'} · {currency}
            </p>
          </div>
        </div>
        <div className={s.actions}>
          <Button variant="outline" onPress={p.onOpenChat}>
            <ChatCircle size={16} aria-hidden="true" /> Chat
          </Button>
          <Button variant="outline" onPress={p.onOpenSettings}>
            <Gear size={16} aria-hidden="true" /> Settings
          </Button>
        </div>
      </header>
      <section className={s.position} aria-label="Your group balance">
        <div className={s.positionHead}>
          <div className={s.stack}>
            {ready ? (
              <div className={s.ledgerCopy}>
                <span className={s.muted}>{p.balanceMeaning}</span>
                <strong
                  className={
                    p.balanceMinor < 0n ? s.negative : p.balanceMinor > 0n ? s.positive : undefined
                  }
                >
                  {formatMinor(p.balanceMinor < 0n ? -p.balanceMinor : p.balanceMinor, currency)}
                </strong>
              </div>
            ) : (
              <div
                className={s.ledgerCopy}
                role={p.balanceStatus === 'loading' ? 'status' : 'alert'}
              >
                <b>
                  {p.balanceStatus === 'loading' ? 'Loading balances…' : 'Balances unavailable'}
                </b>
                {p.balanceError && <small>{p.balanceError}</small>}
              </div>
            )}
            {p.members.length > 0 && (
              <div className={s.avatars}>
                {p.members.slice(0, 6).map((member) => (
                  <PersonAvatar
                    key={member.id}
                    name={member.name}
                    url={member.avatarUrl}
                    avatarId={member.avatarId}
                    size={28}
                  />
                ))}
              </div>
            )}
          </div>
          <div className={s.actions}>
            {ready && p.canSettle && (
              <Button variant="outline" onPress={p.onSettle}>
                Settle up
              </Button>
            )}
            {!ready && p.balanceStatus !== 'loading' && p.onRetry && (
              <Button variant="outline" onPress={p.onRetry}>
                Retry
              </Button>
            )}
            <Button onPress={p.onAddExpense}>
              <Plus size={16} aria-hidden="true" /> Add expense
            </Button>
          </div>
        </div>
        {ready && (
          <dl className={s.positionTotals}>
            <div>
              <dt>Total spend</dt>
              <dd>{p.totalSpend ?? '—'}</dd>
            </div>
            <div>
              <dt>You owe</dt>
              <dd className={s.negative}>{p.owing ?? '—'}</dd>
            </div>
            <div>
              <dt>Owed to you</dt>
              <dd className={s.positive}>{p.owed ?? '—'}</dd>
            </div>
          </dl>
        )}
      </section>
      <div className={s.detailLayout}>
        <div className={s.workspaceStack}>
          {p.lateJoiners?.map((joiner) => (
            <LateJoinerBanner
              key={joiner.userId}
              name={joiner.name}
              missedCount={joiner.missedCount}
              onInclude={() => p.onIncludeLateJoiner?.(joiner.userId)}
              onDismiss={
                p.onDismissLateJoiner ? () => p.onDismissLateJoiner?.(joiner.userId) : undefined
              }
            />
          ))}
          <section className={s.ledgerSection}>
            <SectionTitle
              title="Recent expenses"
              action={
                p.onOpenExpenses ? (
                  <Button size="sm" variant="ghost" onPress={p.onOpenExpenses}>
                    See all →
                  </Button>
                ) : undefined
              }
            />
            {p.activitiesLoading ? (
              <ListSkeleton rows={4} />
            ) : p.activities.length ? (
              <div className={s.expenseRows}>
                <GroupExpenseTimeline
                  expenses={p.activities.map((activity) => ({
                    ...activity,
                    occurredAt: activity.occurredAt ?? 0,
                    detail: [activity.category, activity.account].filter(Boolean).join(' · '),
                  }))}
                  joins={p.joins}
                  onOpen={p.onOpenActivity}
                />
              </div>
            ) : (
              <p className={s.muted}>No shared expenses yet. Add an expense to start the ledger.</p>
            )}
          </section>
        </div>
        <aside className={s.workspaceStack}>
          <section className={s.ledgerSection}>
            <SectionTitle
              title="Balances"
              action={
                <Button size="sm" variant="ghost" onPress={p.onOpenBalances}>
                  View all →
                </Button>
              }
            />
            {!ready ? (
              <p className={s.muted}>
                {p.balanceStatus === 'loading' ? pending : 'Complete balances unavailable.'}
              </p>
            ) : allSettled ? (
              <p className={s.muted}>Everyone is settled up.</p>
            ) : p.balances ? (
              <>
                <div className={s.detailBalances}>
                  <MemberBalanceBars
                    balances={p.balances}
                    currency={currency}
                    people={people}
                    meId={p.meId}
                    onPressMember={p.onSettleWith}
                  />
                </div>
                {transfers.length > 0 && (
                  <div className={s.transferList}>
                    <h3>Suggested transfers</h3>
                    <SuggestedTransfers
                      transfers={transfers}
                      currency={currency}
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
                  </div>
                )}
              </>
            ) : null}
          </section>
          <section className={s.ledgerSection}>
            <SectionTitle title="Recent settlements" />
            {p.settlements.length ? (
              <div className={s.settlementRows}>
                {p.settlements.map((settlement) => (
                  <SettlementHistoryRow
                    key={settlement.id}
                    description={settlement.description}
                    amountMinor={settlement.amountMinor}
                    currency={settlement.currency}
                    date={settlement.date}
                    note={settlement.note}
                  />
                ))}
              </div>
            ) : (
              <p className={s.muted}>No payments recorded yet.</p>
            )}
          </section>
          {shownTotal > 0n && (
            <section className={s.ledgerSection}>
              <SectionTitle
                title="Where it goes"
                caption="By category · recent expenses"
                action={
                  <Button size="sm" variant="ghost" onPress={p.onOpenAnalytics}>
                    <ChartBar size={16} aria-hidden="true" /> Analytics
                  </Button>
                }
              />
              <div className={s.donutLayout}>
                <div
                  className={s.donut}
                  style={{ background: `conic-gradient(${stops.join(',')})` }}
                >
                  <span>
                    {formatMinor(shownTotal, currency)}
                    <br />
                    <small className={s.muted}>Shown spend</small>
                  </span>
                </div>
                <div className={s.legend}>
                  {currencyInsights.map((insight, index) => (
                    <div key={`${insight.currency}:${insight.category}`} className={s.legendRow}>
                      <span
                        className={s.dot}
                        style={{ background: colors[index % colors.length] }}
                      />
                      <span>{insight.category}</span>
                      <strong>{formatMinor(insight.amount, insight.currency)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
          <section className={s.ledgerSection}>
            <SectionTitle
              title="Recent messages"
              action={
                <Button variant="ghost" size="sm" onPress={p.onOpenChat}>
                  Open chat →
                </Button>
              }
            />
            {messages.map((item) => (
              <div className={s.ledgerEntry} key={item.id}>
                <PersonAvatar
                  name={item.ownMessage ? 'You' : (item.sender ?? 'Member')}
                  url={item.senderAvatarUrl}
                  avatarId={item.senderAvatarId}
                  size={28}
                />
                <div className={s.ledgerCopy}>
                  <strong>{item.sender ?? 'You'}</strong>
                  <small>
                    {item.text ??
                      (item.attachmentUrl
                        ? 'Shared a bill image'
                        : 'Bill image no longer available')}
                  </small>
                </div>
                <small className={`${s.ledgerAmount} ${s.muted}`}>{item.date}</small>
              </div>
            ))}
            {!messages.length &&
              (p.chat.loading ? (
                <ListSkeleton rows={2} />
              ) : p.chat.error ? (
                <p className={settleStyles.muted} role="alert">
                  {p.chat.error}
                </p>
              ) : (
                <p className={s.muted}>
                  {p.chat.canSend
                    ? 'No messages yet.'
                    : 'Connect and sync the group to load messages.'}
                </p>
              ))}
          </section>
          {p.members.some((member) => member.username) && (
            <section className={s.ledgerSection}>
              <SectionTitle title="People" />
              <div className={settleStyles.chips}>
                {p.members
                  .filter((member) => member.username)
                  .map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      className={settleStyles.chip}
                      onClick={() => p.onOpenPerson(member.username!)}
                    >
                      <PersonAvatar
                        name={member.name}
                        url={member.avatarUrl}
                        avatarId={member.avatarId}
                        size={26}
                      />
                      <span>{member.name || member.username}</span>
                    </button>
                  ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </GroupPage>
  );
}
