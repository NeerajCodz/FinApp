import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Plus, ShieldCheck } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Input, NativeSelect, Text, Typography, useTheme } from '@finapp/ui/native';
import { FinanceEmptyState } from './FinanceEmptyState';
import { GroupCard } from './GroupCard';
import { GroupMetric, GroupPanel, GroupTile } from './GroupPrimitives';
import {
  InvitationInbox,
  type IncomingInvitation,
  type InvitationResponse,
} from './IncomingInvitations';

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

const sortOptions = [
  { value: 'recent', label: 'Saved order' },
  { value: 'name', label: 'Name' },
];

function PanelTitle({ children }: { children: string }) {
  const { tokens } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{
        color: tokens.foreground,
        fontSize: 17,
        lineHeight: 24,
        fontFamily: 'Manrope_700Bold',
      }}
    >
      {children}
    </Text>
  );
}

/** Groups overview (web twin): balances, your groups, settlements and recent activity. */
export function GroupsOverviewScreen(p: GroupsOverviewScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [invitationsOpen, setInvitationsOpen] = useState(!!p.showInvitations);
  useEffect(() => {
    if (p.showInvitations) setInvitationsOpen(true);
  }, [p.showInvitations]);
  const filtered = useMemo(() => {
    const result = p.groups.filter((group) =>
      group.name.toLowerCase().includes(query.trim().toLowerCase()),
    );
    return sort === 'name' ? [...result].sort((a, b) => a.name.localeCompare(b.name)) : result;
  }, [p.groups, query, sort]);
  const muted = { color: tokens.foregroundMuted, fontSize: 13, lineHeight: 19 } as const;
  const container = {
    paddingHorizontal: 16,
    paddingTop: insets.top + 14,
    paddingBottom: insets.bottom + 32,
    gap: 12,
  } as const;

  if (!p.signedIn)
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={container}
      >
        <Typography variant="title" accessibilityRole="header">
          Groups
        </Typography>
        <Text style={muted}>Sign in to view your saved groups and shared expenses.</Text>
        <Button onPress={p.onSignIn}>Sign in</Button>
      </ScrollView>
    );

  const balanceValue = (key: 'owed' | 'owing') =>
    p.summaries.length
      ? p.summaries.map((summary) => summary[key]).join(' · ')
      : p.balancesLoading
        ? 'Loading…'
        : p.groups.length
          ? 'Unavailable'
          : '—';

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: 6 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: tokens.foreground,
              fontSize: 30,
              lineHeight: 36,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              letterSpacing: -0.6,
            }}
          >
            Groups
          </Text>
          <Text style={{ color: tokens.foregroundMuted, fontSize: 16, lineHeight: 23 }}>
            Share expenses, settle up, and keep the conversation going.
          </Text>
        </View>

        <Input
          accessibilityLabel="Search groups"
          placeholder="Search groups…"
          value={query}
          onChangeText={setQuery}
        />
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <Button variant="outline" onPress={() => setInvitationsOpen(true)}>
            {`Invitations${p.invitations?.length ? ` (${p.invitations.length})` : ''}`}
          </Button>
          <Button onPress={p.onCreate} accessibilityLabel="New group">
            <Plus size={18} color={tokens.primaryForeground} />
            <Text
              style={{
                color: tokens.primaryForeground,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 15,
                marginLeft: 8,
              }}
            >
              New group
            </Text>
          </Button>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <GroupMetric
            title="You are owed"
            value={balanceValue('owed')}
            detail={p.summaries.length ? 'Complete group balances' : 'Full history required'}
            icon="phosphor:ArrowDownLeft"
            color={tokens.positive}
          />
          <GroupMetric
            title="You owe"
            value={balanceValue('owing')}
            detail={p.summaries.length ? 'Across loaded groups' : 'No partial balance shown'}
            icon="phosphor:ArrowUpRight"
            color={tokens.expense}
          />
          <GroupMetric
            title="Active groups"
            value={p.loading ? '…' : String(p.groups.length)}
            detail="Saved on this device"
            icon="phosphor:UsersThree"
            color={tokens.chart.violet}
          />
          <GroupMetric
            title="Recorded settlements"
            value={String(p.activities.filter((item) => item.kind === 'settlement').length)}
            detail="In recent activity"
            icon="phosphor:Receipt"
            color={tokens.warning}
          />
        </View>

        {p.error ? (
          <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
            Saved groups could not be read: {p.error}
          </Text>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 8 }}>
          <View style={{ flex: 1, paddingBottom: 10 }}>
            <Text
              accessibilityRole="header"
              style={{
                color: tokens.foreground,
                fontSize: 22,
                lineHeight: 28,
                fontFamily: 'Manrope_700Bold',
              }}
            >
              Your groups
            </Text>
          </View>
          <NativeSelect
            label="Sort by"
            options={sortOptions}
            value={sort}
            onChange={setSort}
            style={{ width: '48%' }}
          />
        </View>

        {p.loading ? (
          <GroupPanel>
            <Text accessibilityLiveRegion="polite" style={muted}>
              Loading groups…
            </Text>
          </GroupPanel>
        ) : p.error ? (
          <FinanceEmptyState
            kind="group"
            title="Groups unavailable"
            description="Your saved groups could not be loaded."
          />
        ) : !filtered.length ? (
          <FinanceEmptyState
            kind={query ? 'search' : 'group'}
            title={query ? 'No matching groups' : 'No groups yet'}
            description={
              query
                ? 'Try another group name.'
                : 'Create a group for expenses you share with people.'
            }
            action={!query ? <Button onPress={p.onCreate}>Create group</Button> : undefined}
          />
        ) : (
          filtered.map((group) => (
            <GroupCard
              key={group.id}
              {...group}
              meta={`${group.memberCount} members · ${group.currency}`}
              meaning={group.balanceMeaning}
              onPress={() => p.onOpenGroup(group.id)}
              onOpenChat={() => p.onOpenChat(group.id)}
            />
          ))
        )}

        <GroupPanel style={{ borderRadius: 12 }}>
          <PanelTitle>Settlements</PanelTitle>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <GroupTile icon="phosphor:ArrowsLeftRight" color={tokens.chart.violet} size={42} />
            <Text style={[muted, { flex: 1 }]}>
              Open a group to see complete member balances and record a settlement.
            </Text>
          </View>
          <Text style={muted}>No scheduled settlement data is available.</Text>
        </GroupPanel>

        <GroupPanel style={{ borderRadius: 12 }}>
          <PanelTitle>Recent group activity</PanelTitle>
          {p.activities.length ? (
            <View style={{ gap: 9 }}>
              {p.activities.slice(0, 7).map((activity) => (
                <View
                  key={activity.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingVertical: 7,
                  }}
                >
                  <GroupTile
                    icon={
                      activity.kind === 'expense' ? 'phosphor:Receipt' : 'phosphor:ArrowsLeftRight'
                    }
                    color={activity.kind === 'expense' ? tokens.warning : tokens.positive}
                    size={42}
                  />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 13, lineHeight: 18, fontFamily: 'Manrope_700Bold' }}
                    >
                      {activity.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{ color: tokens.foregroundMuted, fontSize: 11, lineHeight: 15 }}
                    >
                      {activity.groupName} · {activity.date}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 13,
                      lineHeight: 18,
                      fontFamily: 'Manrope_700Bold',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {activity.amount}
                  </Text>
                </View>
              ))}
            </View>
          ) : p.balancesLoading ? (
            <Text style={muted}>Loading recent activity…</Text>
          ) : (
            <FinanceEmptyState
              kind="activity"
              compact
              title="No recent group activity"
              description="Activity appears here after expenses and settlements are recorded."
            />
          )}
        </GroupPanel>

        <GroupPanel style={{ borderRadius: 12 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <ShieldCheck size={30} color={tokens.foreground} />
            <View style={{ flex: 1, gap: 4 }}>
              <PanelTitle>Roles & permissions</PanelTitle>
              <Text style={muted}>
                Owners and admins manage members, appearance and chat retention.
              </Text>
            </View>
          </View>
        </GroupPanel>
      </ScrollView>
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
