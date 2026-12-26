import React from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CaretRight, ChartBar, MagnifyingGlass } from '@finapp/ui/icons/native';
import { Avatar, Text, useTheme } from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';
import { GroupTile } from './GroupPrimitives';
import {
  matchesHubSearch,
  personStatus,
  unreadBadge,
  type HubGroup,
  type HubPerson,
} from '../peopleHub';

export type PeopleHubScreenProps = {
  people: readonly HubPerson[] | undefined;
  groups: readonly HubGroup[] | undefined;
  peopleTruncated?: boolean;
  /** Rendered at the top right next to the analytics button (e.g. the profile avatar). */
  headerAction?: React.ReactNode;
  onOpenAnalytics: () => void;
  onOpenPeople: () => void;
  onOpenGroups: () => void;
  onOpenPerson: (person: HubPerson) => void;
  onOpenPersonAnalytics: (person: HubPerson) => void;
  onOpenGroup: (group: HubGroup) => void;
  onOpenGroupAnalytics: (group: HubGroup) => void;
};

const PEOPLE_PREVIEW = 3;
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

function HubAnalyticsButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 48,
        minHeight: 48,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
      })}
    >
      <ChartBar size={20} color={tokens.primary} />
    </Pressable>
  );
}

function HubSection({
  title,
  link,
  onPress,
  children,
}: {
  title: string;
  link: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          columnGap: 8,
        }}
      >
        <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700' }}>
          {title}
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={onPress}
          style={({ pressed }) => ({
            minWidth: 48,
            minHeight: 48,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 3,
            backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
          })}
        >
          <Text style={{ color: tokens.primary, fontSize: 13, fontWeight: '600' }}>{link}</Text>
          <CaretRight size={15} color={tokens.primary} />
        </Pressable>
      </View>
      <View style={{ borderTopWidth: 1, borderColor: tokens.borderSubtle }}>{children}</View>
    </View>
  );
}

function HubNote({ children }: { children: React.ReactNode }) {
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

function HubRow({
  title,
  detail,
  leading,
  unread,
  balance,
  tone,
  onOpen,
  onAnalytics,
}: {
  title: string;
  detail?: string;
  leading: React.ReactNode;
  unread: string | null;
  balance?: string;
  tone?: HubGroup['balanceTone'];
  onOpen: () => void;
  onAnalytics: () => void;
}) {
  const { tokens } = useTheme();
  const balanceColor =
    tone === 'positive'
      ? tokens.income
      : tone === 'negative'
        ? tokens.expense
        : tokens.foregroundMuted;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, detail, balance, unread ? `${unread} new messages` : '']
          .filter(Boolean)
          .join(', ')}
        onPress={onOpen}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          minHeight: 56,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingVertical: 6,
          backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
        })}
      >
        {leading}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600' }}>
            {title}
          </Text>
          {detail ? (
            <Text numberOfLines={1} style={{ color: tokens.foregroundMuted, fontSize: 12 }}>
              {detail}
            </Text>
          ) : null}
        </View>
        {balance || unread ? (
          <View style={{ maxWidth: '45%', alignItems: 'flex-end', gap: 2 }}>
            {balance ? (
              <Text
                style={{
                  color: balanceColor,
                  fontSize: 13,
                  fontWeight: '600',
                  textAlign: 'right',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {balance}
              </Text>
            ) : null}
            {unread ? (
              <Text
                style={{
                  color: tokens.primaryForeground,
                  backgroundColor: tokens.primary,
                  borderRadius: 10,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  fontSize: 11,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {unread}
              </Text>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      <HubAnalyticsButton label={`${title} analytics`} onPress={onAnalytics} />
    </View>
  );
}

/** Open people and groups directly, with unread counts and balances at the row edge. */
export function PeopleHubScreen(p: PeopleHubScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = React.useState('');
  const [showAllPeople, setShowAllPeople] = React.useState(false);
  const searching = query.trim().length > 0;
  const people = searching
    ? p.people?.filter((person) => matchesHubSearch(person, query))
    : p.people;
  const groups = searching ? p.groups?.filter((group) => matchesHubSearch(group, query)) : p.groups;
  const peoplePreview = !searching && (people?.length ?? 0) > PEOPLE_PREVIEW;
  const visiblePeople = peoplePreview && !showAllPeople ? people?.slice(0, PEOPLE_PREVIEW) : people;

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
        gap: 8,
      }}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text
          accessibilityRole="header"
          style={{ flex: 1, fontSize: 26, lineHeight: 32, fontFamily: 'SpaceGrotesk_600SemiBold' }}
        >
          People
        </Text>
        <HubAnalyticsButton label="People analytics" onPress={p.onOpenAnalytics} />
        {p.headerAction}
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingLeft: 10,
          paddingRight: query ? 0 : 10,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.input,
        }}
      >
        <MagnifyingGlass size={18} color={tokens.foregroundMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search people and groups"
          placeholderTextColor={tokens.foregroundMuted}
          selectionColor={tokens.primary}
          accessibilityLabel="Search people and groups"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{ flex: 1, minHeight: 48, color: tokens.foreground, fontSize: 15 }}
        />
        {query ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => setQuery('')}
            style={{
              minWidth: 48,
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 6,
            }}
          >
            <Text style={{ color: tokens.primary, fontSize: 13, fontWeight: '600' }}>Clear</Text>
          </Pressable>
        ) : null}
      </View>

      <HubSection title="Contacts" link="Friends & requests" onPress={p.onOpenPeople}>
        {visiblePeople === undefined ? (
          <HubNote>Loading people…</HubNote>
        ) : visiblePeople.length ? (
          visiblePeople.map((person) => (
            <HubRow
              key={person.id}
              title={person.displayName}
              detail={personStatus(person) || (person.username ? `@${person.username}` : undefined)}
              unread={unreadBadge(person.unreadCount, person.unreadCapped)}
              leading={
                <View>
                  <Avatar
                    initials={initialsOf(person.displayName)}
                    label={person.displayName}
                    size={36}
                    imageUrl={person.avatarUrl}
                    avatarId={person.avatarId}
                  />
                  {person.active ? (
                    <View
                      style={{
                        position: 'absolute',
                        right: 0,
                        bottom: 0,
                        width: 11,
                        height: 11,
                        borderRadius: 6,
                        borderWidth: 2,
                        borderColor: tokens.background,
                        backgroundColor: tokens.positive,
                      }}
                    />
                  ) : null}
                </View>
              }
              onOpen={() => p.onOpenPerson(person)}
              onAnalytics={() => p.onOpenPersonAnalytics(person)}
            />
          ))
        ) : (
          <HubNote>{searching ? 'No matching contacts.' : 'Add friends to see them here.'}</HubNote>
        )}
        {peoplePreview ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showAllPeople }}
            onPress={() => setShowAllPeople((current) => !current)}
            style={({ pressed }) => ({
              minHeight: 48,
              justifyContent: 'center',
              alignSelf: 'flex-start',
              paddingHorizontal: 6,
              backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
            })}
          >
            <Text style={{ color: tokens.primary, fontSize: 13, fontWeight: '600' }}>
              {showAllPeople ? 'Show fewer contacts' : 'Show more contacts'}
            </Text>
          </Pressable>
        ) : null}
        {p.peopleTruncated ? <HubNote>Some contacts may be omitted.</HubNote> : null}
      </HubSection>

      <HubSection title="Groups" link="All groups" onPress={p.onOpenGroups}>
        {groups === undefined ? (
          <HubNote>Loading groups…</HubNote>
        ) : groups.length ? (
          groups.map((group) => (
            <HubRow
              key={group.id}
              title={group.name}
              detail={`${group.memberCount} ${group.memberCount === 1 ? 'member' : 'members'}`}
              unread={unreadBadge(group.unreadCount, group.unreadCapped)}
              balance={group.balanceLabel}
              tone={group.balanceTone}
              leading={<GroupTile icon={group.icon} color={group.color} size={36} />}
              onOpen={() => p.onOpenGroup(group)}
              onAnalytics={() => p.onOpenGroupAnalytics(group)}
            />
          ))
        ) : (
          <HubNote>
            {searching ? 'No matching groups.' : 'Create a group to split expenses.'}
          </HubNote>
        )}
      </HubSection>
    </ScrollView>
  );
}
