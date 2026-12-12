import React from 'react';
import { View } from 'react-native';
import { CalendarClock } from '@finapp/ui/icons/native';
import { Typography, useTheme } from '@finapp/ui/native';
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

const billsCopy = homeCopy.bills;

export function HomeRecurring({
  data,
  currency,
  onSeeAllBills,
}: {
  data: HomeDashboardData;
  currency: string;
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
  );
}
