import React from 'react';
import { View } from 'react-native';
import { ArrowUpRight, CalendarClock, UsersThree } from '@finapp/ui/icons/native';
import { Pressable, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@finapp/ui/finance/money';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';
import {
  HomeEmptyAction,
  HomeHeadingAction,
  HomePanel,
  HomeSectionHeading,
} from './HomeSectionHeading';

const groupsCopy = homeCopy.groups;
const billsCopy = homeCopy.bills;

export function HomeGroupsBills({
  data,
  currency,
  onOpenGroup,
  onSeeAllGroups,
  onSeeAllBills,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenGroup: (id: string) => void;
  onSeeAllGroups: () => void;
  onSeeAllBills: () => void;
}) {
  const { tokens } = useTheme();
  const iconTile = {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: tokens.surfaceSubtle,
  } as const;
  return (
    <View style={{ gap: 12 }}>
      <HomePanel>
        <HomeSectionHeading
          eyebrow={groupsCopy.eyebrow}
          title={groupsCopy.title}
          action={<HomeHeadingAction label={groupsCopy.action} onPress={onSeeAllGroups} />}
        />
        {data.groups.length ? (
          data.groups.map((group) => (
            <Pressable
              key={group.id}
              accessibilityRole="button"
              onPress={() => onOpenGroup(group.id)}
              style={({ pressed }) => ({
                minHeight: 58,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 11,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <View style={iconTile}>
                <UsersThree size={17} color={tokens.primary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Typography variant="bodyLarge" numberOfLines={1}>
                  {group.name}
                </Typography>
                <Typography variant="caption" numberOfLines={1}>
                  {groupsCopy.members(group.memberCount)} ·{' '}
                  {groupsCopy.spent(formatMinor(group.spentMinor, group.currency || currency))}
                </Typography>
              </View>
              <ArrowUpRight size={15} color={tokens.foregroundMuted} />
            </Pressable>
          ))
        ) : (
          <FinanceEmptyState
            kind="group"
            compact
            title={groupsCopy.emptyTitle}
            description={groupsCopy.emptyDescription}
            action={<HomeEmptyAction label={groupsCopy.emptyAction} onPress={onSeeAllGroups} />}
          />
        )}
      </HomePanel>
      <HomePanel>
        <HomeSectionHeading
          eyebrow={billsCopy.eyebrow}
          title={billsCopy.title}
          action={<HomeHeadingAction label={billsCopy.action} onPress={onSeeAllBills} />}
        />
        {data.upcomingBills.length ? (
          data.upcomingBills.map((bill) => (
            <View
              key={bill.id}
              style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <View style={iconTile}>
                <CalendarClock size={17} color={tokens.primary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Typography variant="bodyLarge" numberOfLines={1}>
                  {bill.name}
                </Typography>
                <Typography variant="caption">
                  {new Date(bill.nextOccurrence).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </Typography>
              </View>
              <Typography variant="small" numberOfLines={1}>
                {formatMinor(bill.amountMinor, bill.currency || currency)}
              </Typography>
            </View>
          ))
        ) : (
          <FinanceEmptyState
            kind="recurring"
            compact
            title={billsCopy.emptyTitle}
            description={billsCopy.emptyDescription}
            action={<HomeEmptyAction label={billsCopy.emptyAction} onPress={onSeeAllBills} />}
          />
        )}
      </HomePanel>
    </View>
  );
}
