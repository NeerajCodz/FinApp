'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, useTheme } from '@finapp/ui/web';
import { ArrowDownLeft, ArrowUpRight, CaretRight, ChatCircle, Plus } from '@phosphor-icons/react';
import { GroupPage, PersonAvatar, s, Tile } from './GroupUI';
import {
  InvitationInbox,
  type IncomingInvitation,
  type InvitationResponse,
} from './IncomingInvitations';
import { FinanceEmptyState } from './FinanceEmptyState';
export type GroupOverviewItem = {
  id: string;
  /** Server id (chat and unread counts are keyed by it); missing for unsynced groups. */
  cloudId?: string;
  name: string;
  currency: string;
  icon?: string;
  color?: string;
  memberCount: number;
  balance: string;
  balanceMeaning: string;
  description?: string;
  members?: readonly { name: string; avatarId?: string; avatarUrl?: string | null }[];
  role?: string;
};
export type GroupOverviewSummary = { currency: string; owed: string; owing: string };
export type GroupOverviewActivity = {
  id: string;
  title: string;
  groupName: string;
  kind: 'expense' | 'settlement';
  amount: string;
  date: string;
};
export type GroupsOverviewScreenProps = {
  groups: readonly GroupOverviewItem[];
  summaries: readonly GroupOverviewSummary[];
  activities: readonly GroupOverviewActivity[];
  balancesLoading: boolean;
  loading: boolean;
  error?: string;
  onCreate: () => void;
  onOpenGroup: (id: string) => void;
  onOpenChat: (id: string) => void;
  signedIn: boolean;
  onSignIn: () => void;
  invitations?: readonly IncomingInvitation[];
  invitationsLoading: boolean;
  invitationsError?: string;
  onRespondToInvitation: InvitationResponse;
  showInvitations?: boolean;
};
export function GroupsOverviewScreen(p: GroupsOverviewScreenProps) {
  const { tokens } = useTheme();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [invitationsOpen, setInvitationsOpen] = useState(!!p.showInvitations);
  useEffect(() => {
    if (p.showInvitations) setInvitationsOpen(true);
  }, [p.showInvitations]);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const result = term
      ? p.groups.filter((group) => group.name.toLowerCase().includes(term))
      : p.groups;
    return sort === 'name' ? result.toSorted((a, b) => a.name.localeCompare(b.name)) : result;
  }, [p.groups, query, sort]);
  if (!p.signedIn)
    return (
      <GroupPage>
        <header className={s.workspaceHeader}>
          <div>
            <h1>Groups</h1>
            <p className={s.muted}>Sign in to view your saved groups and shared expenses.</p>
          </div>
          <Button onPress={p.onSignIn}>Sign in</Button>
        </header>
      </GroupPage>
    );
  const searching = query.trim().length > 0;
  const settlementCount = p.activities.reduce(
    (count, activity) => count + Number(activity.kind === 'settlement'),
    0,
  );
  const balanceStatus = p.balancesLoading
    ? 'Loading complete balances…'
    : p.groups.length
      ? 'Complete balances unavailable'
      : 'No group balances yet';
  return (
    <>
      <GroupPage>
        <header className={s.workspaceHeader}>
          <div>
            <h1>Groups</h1>
            <p className={s.muted}>Shared expenses, balances, and conversations.</p>
          </div>
          <div className={s.actions}>
            <Button variant="outline" onPress={() => setInvitationsOpen(true)}>
              Invitations{p.invitations?.length ? ` (${p.invitations.length})` : ''}
            </Button>
            <Button onPress={p.onCreate}>
              <Plus size={18} aria-hidden="true" /> New group
            </Button>
          </div>
        </header>
        <section className={s.balanceStrip} aria-label="Your group balances">
          <div className={s.balanceHead} aria-hidden="true">
            <span>Currency</span>
            <span>
              <ArrowDownLeft size={14} /> You are owed
            </span>
            <span>
              <ArrowUpRight size={14} /> You owe
            </span>
          </div>
          {p.summaries.length ? (
            p.summaries.map(({ currency, owed, owing }) => (
              <dl className={s.balanceLine} key={currency}>
                <div>
                  <dt className="finapp-sr-only">Currency</dt>
                  <dd>{currency}</dd>
                </div>
                <div className={s.positive}>
                  <dt className="finapp-sr-only">You are owed</dt>
                  <dd>{owed}</dd>
                </div>
                <div className={s.negative}>
                  <dt className="finapp-sr-only">You owe</dt>
                  <dd>{owing}</dd>
                </div>
              </dl>
            ))
          ) : (
            <p className={s.balanceStatus} role="status">
              {balanceStatus}
            </p>
          )}
        </section>
        <div className={s.directoryLayout}>
          <section className={s.ledgerSection}>
            <div className={s.sectionHead}>
              <h2>Your groups</h2>
              {!p.loading && !p.error && (
                <span className={s.muted}>
                  {searching
                    ? `${filtered.length} of ${p.groups.length}`
                    : `${p.groups.length} saved`}
                </span>
              )}
            </div>
            <div className={s.directoryToolbar}>
              <Input
                type="search"
                aria-label="Search groups"
                placeholder="Search groups…"
                value={query}
                onChangeText={setQuery}
              />
              <select
                aria-label="Sort groups"
                value={sort}
                onChange={(e) => setSort(e.currentTarget.value)}
              >
                <option value="recent">Saved order</option>
                <option value="name">Name A–Z</option>
              </select>
            </div>
            {p.loading ? (
              <p className={s.muted} role="status">
                Loading groups…
              </p>
            ) : p.error ? (
              <p className={s.error} role="alert">
                Saved groups could not be read: {p.error}
              </p>
            ) : !filtered.length ? (
              <FinanceEmptyState
                kind={searching ? 'search' : 'group'}
                compact
                title={searching ? 'No matching groups' : 'No groups yet'}
                description={
                  searching
                    ? 'Try another group name.'
                    : 'Create a group for expenses you share with people.'
                }
              />
            ) : (
              <ul className={s.ledgerList}>
                {filtered.map((group) => {
                  const name = group.name.trim() || 'Group';
                  const meaning = group.balanceMeaning.toLowerCase();
                  const tone = meaning.includes('you owe')
                    ? s.negative
                    : meaning.includes('owed')
                      ? s.positive
                      : '';
                  return (
                    <li key={group.id} className={s.directoryRow}>
                      <button
                        type="button"
                        className={s.groupLink}
                        onClick={() => p.onOpenGroup(group.id)}
                      >
                        <Tile icon={group.icon} color={group.color} size={40} />
                        <span className={s.ledgerCopy}>
                          <strong>{name}</strong>
                          {group.description && <small>{group.description}</small>}
                          <small>
                            {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'} ·{' '}
                            {group.currency}
                            {group.role &&
                              ` · ${group.role === 'owner' ? 'Owner' : group.role === 'admin' ? 'Admin' : 'Member'}`}
                          </small>
                          {group.members?.length ? (
                            <span className={s.avatars} aria-hidden="true">
                              {group.members.slice(0, 4).map((member, index) => (
                                <PersonAvatar
                                  key={index}
                                  name={member.name}
                                  url={member.avatarUrl}
                                  avatarId={member.avatarId}
                                  size={22}
                                />
                              ))}
                            </span>
                          ) : null}
                        </span>
                        <CaretRight size={16} aria-hidden="true" />
                      </button>
                      <div className={s.ledgerAmount}>
                        <strong className={tone}>{group.balance || '—'}</strong>
                        <small>{group.balanceMeaning}</small>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Chat in ${name}`}
                        onPress={() => p.onOpenChat(group.id)}
                      >
                        <ChatCircle size={16} aria-hidden="true" /> Chat
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className={s.ledgerSection}>
            <div className={s.sectionHead}>
              <h2>Recent activity</h2>
              {p.activities.length > 0 && (
                <span className={s.muted}>
                  {settlementCount} {settlementCount === 1 ? 'settlement' : 'settlements'}
                </span>
              )}
            </div>
            {p.activities.length ? (
              <ul className={s.ledgerList}>
                {p.activities.slice(0, 7).map((activity) => (
                  <li key={activity.id} className={s.ledgerEntry}>
                    <Tile
                      icon={
                        activity.kind === 'expense'
                          ? 'phosphor:Receipt'
                          : 'phosphor:ArrowsLeftRight'
                      }
                      color={activity.kind === 'expense' ? tokens.warning : tokens.positive}
                      size={32}
                    />
                    <div className={s.ledgerCopy}>
                      <strong>
                        {activity.title || (activity.kind === 'expense' ? 'Expense' : 'Settlement')}
                      </strong>
                      <small>
                        {activity.groupName} · {activity.date}
                      </small>
                    </div>
                    <strong className={s.ledgerAmount}>{activity.amount}</strong>
                  </li>
                ))}
              </ul>
            ) : p.balancesLoading ? (
              <p className={s.muted} role="status">
                Loading recent activity…
              </p>
            ) : (
              <p className={s.muted}>Expenses and settlements will appear here.</p>
            )}
          </section>
        </div>
      </GroupPage>
      <InvitationInbox
        invitations={p.invitations}
        loading={p.invitationsLoading}
        error={p.invitationsError}
        onRespond={p.onRespondToInvitation}
        open={invitationsOpen}
        onClose={() => setInvitationsOpen(false)}
      />
    </>
  );
}
