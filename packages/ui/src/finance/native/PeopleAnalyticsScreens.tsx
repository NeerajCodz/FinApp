import React from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, CaretRight, ChatCircle } from '@finapp/ui/icons/native';
import { Avatar, Text, useTheme } from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';
import { GroupTile } from './GroupPrimitives';
import { formatLowerBound, personStatus, type HubGroup, type HubPerson } from '../peopleHub';

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Screen({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        alignSelf: 'center',
        width: '100%',
        maxWidth: 680,
        paddingTop: insets.top + 4,
        paddingLeft: Math.max(12, insets.left),
        paddingRight: Math.max(12, insets.right),
        paddingBottom: insets.bottom + 24,
        gap: 12,
      }}
    >
      {children}
    </ScrollView>
  );
}

function Header({
  title,
  subtitle,
  onBack,
  leading,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  leading?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={onBack}
        style={({ pressed }) => ({
          width: 48,
          minHeight: 48,
          borderRadius: 10,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
        })}
      >
        <ArrowLeft size={20} color={tokens.foreground} />
      </Pressable>
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          accessibilityRole="header"
          style={{ fontSize: 23, fontFamily: 'SpaceGrotesk_600SemiBold' }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>{subtitle}</Text>
        ) : null}
      </View>
    </View>
  );
}

function Metrics({
  items,
}: {
  items: readonly { label: string; value: string; note?: string; indicator?: string }[];
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: 12,
        borderBottomWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      {items.map(({ label, value, note, indicator }) => (
        <View key={label} style={{ flexGrow: 1, minWidth: 66, paddingVertical: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {indicator ? (
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: indicator }} />
            ) : null}
            <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>{label}</Text>
          </View>
          <Text style={{ fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
            {value}
          </Text>
          {note ? (
            <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>{note}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 17, fontWeight: '700', paddingBottom: 6 }}
      >
        {title}
      </Text>
      <View style={{ borderTopWidth: 1, borderColor: tokens.borderSubtle }}>{children}</View>
    </View>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{ color: tokens.foregroundMuted, fontSize: 13, paddingVertical: 8 }}
    >
      {children}
    </Text>
  );
}

function LedgerLine({
  label,
  note,
  value,
  tone,
}: {
  label: string;
  note?: string;
  value: string;
  tone?: HubGroup['balanceTone'];
}) {
  const { tokens } = useTheme();
  const valueColor =
    tone === 'positive' ? tokens.income : tone === 'negative' ? tokens.expense : tokens.foreground;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: '600' }}>{label}</Text>
        {note ? <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }}>{note}</Text> : null}
      </View>
      <Text
        style={{
          color: valueColor,
          maxWidth: '58%',
          fontSize: tone ? 17 : 14,
          fontWeight: '700',
          textAlign: 'right',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function Row({
  leading,
  title,
  subtitle,
  trailing,
  trailingTone,
  onPress,
}: {
  leading: React.ReactNode;
  title: string;
  subtitle?: string;
  trailing?: string;
  trailingTone?: HubGroup['balanceTone'];
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, trailing].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 5,
        borderBottomWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
      })}
    >
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600' }}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <Text
          style={{
            maxWidth: '45%',
            fontSize: 13,
            fontWeight: '600',
            textAlign: 'right',
            fontVariant: ['tabular-nums'],
            color:
              trailingTone === 'positive'
                ? tokens.income
                : trailingTone === 'negative'
                  ? tokens.expense
                  : tokens.foregroundMuted,
          }}
        >
          {trailing}
        </Text>
      ) : null}
      <CaretRight size={15} color={tokens.foregroundMuted} />
    </Pressable>
  );
}

function ScaleRow({ label, share, value }: { label: string; share: number; value: string }) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 36,
        gap: 8,
        paddingVertical: 4,
      }}
    >
      <Text numberOfLines={2} style={{ width: '38%', fontSize: 13 }}>
        {label}
      </Text>
      <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: tokens.surfaceRaised }}>
        <View
          style={{
            width: `${Math.max(0, Math.min(1, share)) * 100}%`,
            height: 6,
            borderRadius: 3,
            backgroundColor: tokens.primary,
          }}
        />
      </View>
      <Text
        style={{
          minWidth: 40,
          color: tokens.foregroundMuted,
          fontSize: 12,
          textAlign: 'right',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}

export type PeopleAnalyticsScreenProps = {
  people: readonly HubPerson[] | undefined;
  peopleTruncated?: boolean;
  groups: readonly HubGroup[];
  owed: string;
  owing: string;
  balancesLoading?: boolean;
  onBack: () => void;
  onOpenPerson: (person: HubPerson) => void;
  onOpenGroup: (group: HubGroup) => void;
};

/** Analytics across your network: people, groups, unread and balances. */
export function PeopleAnalyticsScreen(p: PeopleAnalyticsScreenProps) {
  const people = p.people ?? [];
  const unreadCapped =
    Boolean(p.peopleTruncated) ||
    people.some((person) => person.unreadCapped) ||
    p.groups.some((group) => group.unreadCapped);
  const unread =
    people.reduce((sum, person) => sum + person.unreadCount, 0) +
    p.groups.reduce((sum, group) => sum + (group.unreadCount ?? 0), 0);
  const activePeople = people.reduce((count, person) => count + (person.active ? 1 : 0), 0);
  const largestGroups = [...p.groups].sort((a, b) => b.memberCount - a.memberCount).slice(0, 8);
  const maxMembers = Math.max(1, largestGroups[0]?.memberCount ?? 0);
  const owedGroups = p.groups.filter((group) => group.balanceTone === 'positive');
  const owingGroups = p.groups.filter((group) => group.balanceTone === 'negative');

  return (
    <Screen>
      <Header title="People analytics" onBack={p.onBack} />
      <View>
        <LedgerLine label="You are owed" value={p.owed} tone="positive" />
        <LedgerLine label="You owe" value={p.owing} tone="negative" />
        <Metrics
          items={[
            {
              label: 'People',
              value: p.people ? formatLowerBound(people.length, p.peopleTruncated) : '…',
              note: p.people ? `${activePeople} active now` : undefined,
            },
            { label: 'Groups', value: String(p.groups.length) },
            { label: 'Unread', value: p.people ? formatLowerBound(unread, unreadCapped) : '…' },
          ]}
        />
      </View>
      <Section title="Group balances">
        {[...owedGroups, ...owingGroups].map((group) => (
          <Row
            key={group.id}
            leading={<GroupTile icon={group.icon} color={group.color} size={34} />}
            title={group.name}
            trailing={group.balanceLabel}
            trailingTone={group.balanceTone}
            onPress={() => p.onOpenGroup(group)}
          />
        ))}
        {!owedGroups.length && !owingGroups.length ? (
          <Note>{p.balancesLoading ? 'Loading balances…' : 'You’re settled up.'}</Note>
        ) : null}
      </Section>
      <Section title="People">
        {people.length ? (
          people.map((person) => (
            <Row
              key={person.id}
              leading={
                <Avatar
                  initials={initialsOf(person.displayName)}
                  size={34}
                  imageUrl={person.avatarUrl}
                  avatarId={person.avatarId}
                />
              }
              title={person.displayName}
              subtitle={
                personStatus(person) || (person.username ? `@${person.username}` : undefined)
              }
              trailing={
                person.unreadCount
                  ? `${formatLowerBound(person.unreadCount, person.unreadCapped)} unread`
                  : undefined
              }
              onPress={() => p.onOpenPerson(person)}
            />
          ))
        ) : (
          <Note>{p.people === undefined ? 'Loading people…' : 'No people yet.'}</Note>
        )}
      </Section>
      <Section title="Group sizes">
        {largestGroups.length ? (
          largestGroups.map((group) => (
            <ScaleRow
              key={group.id}
              label={group.name}
              share={group.memberCount / maxMembers}
              value={String(group.memberCount)}
            />
          ))
        ) : (
          <Note>No groups yet.</Note>
        )}
      </Section>
    </Screen>
  );
}

export type PersonAnalyticsData = {
  profile: {
    displayName: string;
    username?: string;
    avatarId?: string;
    avatarUrl?: string | null;
  };
  friends: boolean;
  friendsSince: number | null;
  conversationSince: number | null;
  active: boolean | null;
  lastSeenAt: number | null;
  days: readonly { dayStart: number; sent: number; received: number }[];
  totalMessages: number;
  totalMessagesCapped?: boolean;
  mix: { text: number; image: number; audio: number; ai: number };
  sharedGroups: readonly { id: string; name: string; icon?: string; color?: string }[];
};

export type PersonAnalyticsScreenProps = {
  data: PersonAnalyticsData | null | undefined;
  onBack: () => void;
  onMessage?: () => void;
  onOpenProfile?: () => void;
  onOpenGroup: (id: string) => void;
};

/** One person: 30-day message activity, message mix and shared groups. */
export function PersonAnalyticsScreen(p: PersonAnalyticsScreenProps) {
  const { tokens } = useTheme();
  if (p.data === undefined)
    return (
      <Screen>
        <Header title="Analytics" onBack={p.onBack} />
        <Note>Loading analytics…</Note>
      </Screen>
    );
  if (p.data === null)
    return (
      <Screen>
        <Header title="Analytics" subtitle="Not available" onBack={p.onBack} />
        <Note>
          Analytics are available for people you’re friends with, message, or share a group with.
        </Note>
      </Screen>
    );
  const d = p.data;
  let sent = 0;
  let received = 0;
  let activeDays = 0;
  let busiestCount = 0;
  let busiestDay = 0;
  for (const day of d.days) {
    sent += day.sent;
    received += day.received;
    const total = day.sent + day.received;
    if (total > 0) activeDays++;
    if (total > busiestCount) {
      busiestDay = day.dayStart;
      busiestCount = total;
    }
  }
  const since = d.friendsSince ?? d.conversationSince;
  const receivedColor = tokens.chart.blue;
  const mix = [
    ['Text', d.mix.text],
    ['Photos', d.mix.image],
    ['Voice', d.mix.audio],
    ['FinAI replies', d.mix.ai],
  ] as const;
  const actions = [
    { label: 'Message', onPress: p.onMessage, icon: ChatCircle },
    { label: 'View profile', onPress: p.onOpenProfile },
  ];
  return (
    <Screen>
      <Header
        title={d.profile.displayName}
        subtitle={[d.profile.username ? `@${d.profile.username}` : '', personStatus(d)]
          .filter(Boolean)
          .join(' · ')}
        onBack={p.onBack}
        leading={
          <Avatar
            initials={initialsOf(d.profile.displayName)}
            size={40}
            imageUrl={d.profile.avatarUrl}
            avatarId={d.profile.avatarId}
          />
        }
      />
      {p.onMessage || p.onOpenProfile ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {actions.map(({ label, onPress, icon: Icon }) =>
            onPress ? (
              <Pressable
                key={label}
                accessibilityRole="button"
                onPress={onPress}
                style={({ pressed }) => ({
                  minHeight: 48,
                  minWidth: 48,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderWidth: 1,
                  borderRadius: 10,
                  borderColor: tokens.borderSubtle,
                  backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
                })}
              >
                {Icon ? <Icon size={18} color={tokens.primary} /> : null}
                <Text style={{ color: tokens.primary, fontSize: 14, fontWeight: '600' }}>
                  {label}
                </Text>
              </Pressable>
            ) : null,
          )}
        </View>
      ) : null}
      <Section title="Message activity · 30 days">
        <Metrics
          items={[
            { label: 'Messages', value: formatLowerBound(d.totalMessages, d.totalMessagesCapped) },
            { label: 'Sent', value: String(sent), indicator: tokens.primary },
            { label: 'Received', value: String(received), indicator: receivedColor },
            { label: 'Active days', value: String(activeDays) },
          ]}
        />
        {busiestCount ? (
          <View style={{ gap: 4, paddingVertical: 8 }}>
            <View
              accessible
              accessibilityLabel={`Daily messages over the last 30 days. Peak: ${busiestCount} on ${shortDate(busiestDay)}.`}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-end',
                height: 88,
                gap: 2,
                borderBottomWidth: 1,
                borderColor: tokens.borderSubtle,
              }}
            >
              {d.days.map((day) => (
                <View
                  key={day.dayStart}
                  style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}
                >
                  {day.received ? (
                    <View
                      style={{
                        height: `${(day.received / busiestCount) * 100}%`,
                        backgroundColor: receivedColor,
                      }}
                    />
                  ) : null}
                  {day.sent ? (
                    <View
                      style={{
                        height: `${(day.sent / busiestCount) * 100}%`,
                        backgroundColor: tokens.primary,
                      }}
                    />
                  ) : null}
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: tokens.foregroundMuted, fontSize: 11 }}>
                {d.days[0] ? shortDate(d.days[0].dayStart) : ''}
              </Text>
              <Text style={{ color: tokens.foregroundMuted, fontSize: 11 }}>Today</Text>
            </View>
          </View>
        ) : (
          <Note>No messages in the last 30 days.</Note>
        )}
        {busiestCount ? (
          <LedgerLine
            label="Busiest day"
            note={`${busiestCount} messages`}
            value={shortDate(busiestDay)}
          />
        ) : null}
        <LedgerLine
          label={d.friendsSince || (d.friends && !since) ? 'Friends since' : 'Chatting since'}
          value={since ? shortDate(since) : '—'}
        />
      </Section>
      {d.totalMessages > 0 ? (
        <Section title="Message mix">
          {mix.map(([label, value]) =>
            value > 0 ? (
              <ScaleRow
                key={label}
                label={label}
                share={value / d.totalMessages}
                value={`${Math.round((value / d.totalMessages) * 100)}%`}
              />
            ) : null,
          )}
        </Section>
      ) : null}
      <Section title="Shared groups">
        {d.sharedGroups.length ? (
          d.sharedGroups.map((group) => (
            <Row
              key={group.id}
              leading={<GroupTile icon={group.icon} color={group.color} size={34} />}
              title={group.name}
              onPress={() => p.onOpenGroup(group.id)}
            />
          ))
        ) : (
          <Note>No shared groups.</Note>
        )}
      </Section>
    </Screen>
  );
}
