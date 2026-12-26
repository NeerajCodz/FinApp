import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton, Input, Typography, useTheme } from '@finapp/ui/native';
import { ChatCircle } from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { space } from '../../tokens';
import { GroupTile } from './GroupPrimitives';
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

function GroupDirectoryRow({
  group,
  onOpenGroup,
  onOpenChat,
}: {
  group: GroupOverviewItem;
  onOpenGroup: (id: string) => void;
  onOpenChat: (id: string) => void;
}) {
  const { tokens } = useTheme();
  const meaning = group.balanceMeaning.toLowerCase();
  const pending = meaning.startsWith('loading') || meaning.endsWith('unavailable');
  const color = meaning.includes('you owe')
    ? tokens.expense
    : meaning.includes('owed')
      ? tokens.income
      : tokens.foreground;
  const role = group.role === 'owner' ? 'Owner' : group.role === 'admin' ? 'Admin' : undefined;
  const meta = [
    `${group.memberCount} member${group.memberCount === 1 ? '' : 's'}`,
    group.currency,
    role,
  ]
    .filter(Boolean)
    .join(' · ');
  const label = [
    group.name,
    meta,
    group.description,
    group.balanceMeaning,
    pending ? null : group.balance,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={[styles.groupRow, { borderColor: tokens.borderSubtle }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => onOpenGroup(group.id)}
        style={({ pressed }) => [styles.groupLink, pressed && styles.pressed]}
      >
        <GroupTile icon={group.icon} color={group.color} size={36} />
        <View style={styles.identity}>
          <Typography variant="label" numberOfLines={1}>
            {group.name}
          </Typography>
          <Typography variant="caption" numberOfLines={1}>
            {meta}
          </Typography>
          {group.description ? (
            <Typography variant="caption" numberOfLines={1}>
              {group.description}
            </Typography>
          ) : null}
        </View>
        <View style={styles.groupBalance}>
          {pending ? (
            <Typography variant="caption" style={styles.amount}>
              {group.balanceMeaning}
            </Typography>
          ) : (
            <>
              <Typography variant="label" style={[styles.amount, { color }]}>
                {group.balance}
              </Typography>
              <Typography variant="caption" style={styles.amount}>
                {group.balanceMeaning}
              </Typography>
            </>
          )}
        </View>
      </Pressable>
      <IconButton
        label={`Open chat for ${group.name}`}
        variant="ghost"
        onPress={() => onOpenChat(group.id)}
        style={styles.iconTarget}
      >
        <ChatCircle size={19} color={tokens.primary} />
      </IconButton>
    </View>
  );
}

/** Directory of saved groups with complete balances and the latest shared activity. */
export function GroupsOverviewScreen(p: GroupsOverviewScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [invitationsOpen, setInvitationsOpen] = useState(!!p.showInvitations);
  useEffect(() => {
    if (p.showInvitations) setInvitationsOpen(true);
  }, [p.showInvitations]);

  const needle = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!needle && sort === 'recent') return p.groups;
    const result = needle
      ? p.groups.filter((group) => group.name.toLowerCase().includes(needle))
      : [...p.groups];
    return sort === 'name' ? result.sort((a, b) => a.name.localeCompare(b.name)) : result;
  }, [p.groups, needle, sort]);

  const container = [
    styles.container,
    {
      paddingTop: insets.top + space.sm,
      paddingBottom: insets.bottom + space.xxl,
      paddingLeft: insets.left + space.md,
      paddingRight: insets.right + space.md,
    },
  ];
  const screen = [styles.screen, { backgroundColor: tokens.background }];

  if (!p.signedIn) {
    return (
      <ScrollView style={screen} contentContainerStyle={container}>
        <View style={styles.section}>
          <Typography variant="title" accessibilityRole="header">
            Groups
          </Typography>
          <Typography variant="small">
            Sign in to view your saved groups and shared expenses.
          </Typography>
          <Button onPress={p.onSignIn} style={styles.start}>
            Sign in
          </Button>
        </View>
      </ScrollView>
    );
  }

  const inviteCount = p.invitations?.length ?? 0;
  return (
    <>
      <FlatList
        style={screen}
        contentContainerStyle={container}
        keyboardShouldPersistTaps="handled"
        data={p.loading || p.error ? null : filtered}
        keyExtractor={(group) => group.id}
        renderItem={({ item }) => (
          <GroupDirectoryRow group={item} onOpenGroup={p.onOpenGroup} onOpenChat={p.onOpenChat} />
        )}
        ListHeaderComponent={
          <View style={styles.section}>
            <View style={styles.row}>
              <Typography variant="title" accessibilityRole="header" style={styles.identity}>
                Groups
              </Typography>
              <Button onPress={p.onCreate} size="sm" style={styles.target}>
                New group
              </Button>
            </View>

            {p.summaries.length ? (
              <View style={[styles.summary, { borderColor: tokens.borderSubtle }]}>
                <View style={styles.summaryRow}>
                  <Typography variant="caption" style={styles.currency}>
                    Currency
                  </Typography>
                  <Typography variant="caption" style={styles.valueColumn}>
                    Owed to you
                  </Typography>
                  <Typography variant="caption" style={styles.valueColumn}>
                    You owe
                  </Typography>
                </View>
                {p.summaries.map((summary) => (
                  <View key={summary.currency} style={styles.summaryRow}>
                    <Typography variant="label" style={styles.currency}>
                      {summary.currency}
                    </Typography>
                    <Typography
                      variant="label"
                      accessibilityLabel={`${summary.currency} owed to you: ${summary.owed}`}
                      style={[styles.valueColumn, styles.amount, { color: tokens.income }]}
                    >
                      {summary.owed}
                    </Typography>
                    <Typography
                      variant="label"
                      accessibilityLabel={`${summary.currency} you owe: ${summary.owing}`}
                      style={[styles.valueColumn, styles.amount, { color: tokens.expense }]}
                    >
                      {summary.owing}
                    </Typography>
                  </View>
                ))}
              </View>
            ) : p.balancesLoading || p.groups.length ? (
              <Typography variant="caption" accessibilityLiveRegion="polite">
                {p.balancesLoading ? 'Loading balances…' : 'Complete group balances unavailable.'}
              </Typography>
            ) : null}

            <View style={[styles.row, styles.wrap]}>
              <Typography variant="heading" accessibilityRole="header" style={styles.identity}>
                Your groups{!p.loading && !p.error ? ` (${p.groups.length})` : ''}
              </Typography>
              <Button
                variant="ghost"
                size="sm"
                style={styles.target}
                onPress={() => setInvitationsOpen(true)}
              >
                {inviteCount ? `Invitations (${inviteCount})` : 'Invitations'}
              </Button>
            </View>
            <View style={styles.row}>
              <Input
                accessibilityLabel="Search groups"
                placeholder="Search groups"
                value={query}
                onChangeText={setQuery}
                style={styles.search}
              />
              <Button
                variant="outline"
                size="sm"
                style={styles.target}
                accessibilityLabel={`Sort groups: ${sort === 'name' ? 'Name' : 'Saved order'}`}
                accessibilityHint={`Switches to ${sort === 'name' ? 'saved order' : 'name order'}`}
                onPress={() => setSort((current) => (current === 'name' ? 'recent' : 'name'))}
              >
                {`Sort: ${sort === 'name' ? 'Name' : 'Saved'}`}
              </Button>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            {p.loading ? (
              <Typography variant="small" accessibilityLiveRegion="polite">
                {'Loading groups…'}
              </Typography>
            ) : p.error ? (
              <Typography
                variant="small"
                accessibilityRole="alert"
                style={{ color: tokens.destructive }}
              >
                Saved groups could not be read: {p.error}
              </Typography>
            ) : (
              <Typography variant="small">
                {needle
                  ? 'No matching groups. Try another name.'
                  : 'No groups yet. Create one to share expenses.'}
              </Typography>
            )}
          </View>
        }
        ListFooterComponent={
          <View style={styles.activity}>
            <Typography variant="heading" accessibilityRole="header">
              Recent activity
            </Typography>
            {p.activities.length ? (
              p.activities.slice(0, 7).map((activity) => (
                <View
                  key={activity.id}
                  style={[styles.activityRow, { borderColor: tokens.borderSubtle }]}
                >
                  <GroupTile
                    icon={
                      activity.kind === 'expense' ? 'phosphor:Receipt' : 'phosphor:ArrowsLeftRight'
                    }
                    color={activity.kind === 'expense' ? tokens.split : tokens.settlement}
                    size={32}
                  />
                  <View style={styles.identity}>
                    <Typography variant="label" numberOfLines={1}>
                      {activity.title}
                    </Typography>
                    <Typography variant="caption">
                      {activity.groupName} · {activity.date}
                    </Typography>
                  </View>
                  <Typography variant="label" style={[styles.trailing, styles.amount]}>
                    {activity.amount}
                  </Typography>
                </View>
              ))
            ) : (
              <Typography variant="small" accessibilityLiveRegion="polite">
                {p.balancesLoading ? 'Loading recent activity…' : 'No recent expenses or payments.'}
              </Typography>
            )}
          </View>
        }
      />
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

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  section: { gap: space.sm, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  wrap: { flexWrap: 'wrap' },
  identity: { flex: 1, minWidth: 0, gap: space.xxs },
  start: { alignSelf: 'flex-start' },
  target: { minHeight: 48, minWidth: 48 },
  iconTarget: { minWidth: 48, minHeight: 48 },
  search: { flex: 1, minWidth: 0, minHeight: 48 },
  summary: {
    paddingVertical: space.sm,
    gap: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  currency: { width: '24%' },
  valueColumn: { flex: 1, textAlign: 'right' },
  amount: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupLink: {
    flex: 1,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
  },
  groupBalance: { maxWidth: '48%', alignItems: 'flex-end', gap: space.xxs },
  trailing: { maxWidth: '48%' },
  pressed: { opacity: 0.7 },
  empty: { paddingVertical: space.md },
  activity: { marginTop: space.lg, gap: space.xs },
  activityRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
