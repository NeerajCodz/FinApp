import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Button, Card, Typography } from '@finapp/ui/native';
import { formatMinor } from '@finapp/ui/finance/money';
import { Meter } from '../../charts/native';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { CashFlowChart } from '../../analytics/native/CashFlowChart';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';
import { HomeHeadingAction, HomeSectionHeading } from './HomeSectionHeading';

const flowCopy = homeCopy.cashFlow;
const limitsCopy = homeCopy.categoryLimits;

/** Cash flow (year to date) and "Category limits": the categories closest to their monthly limit. */
export function HomeFlowLimits({
  data,
  currency,
  onOpenAnalytics,
  onOpenCategory,
  onSeeAllCategories,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenAnalytics?: () => void;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 13 }}>
        <HomeSectionHeading
          eyebrow={flowCopy.eyebrow}
          title={flowCopy.title}
          action={
            onOpenAnalytics ? (
              <HomeHeadingAction label={flowCopy.action} onPress={onOpenAnalytics} arrow />
            ) : undefined
          }
        />
        <CashFlowChart buckets={data.cashFlow} currency={currency} />
      </Card>
      <Card style={{ gap: 8 }}>
        <HomeSectionHeading
          eyebrow={limitsCopy.eyebrow}
          title={limitsCopy.title}
          action={<HomeHeadingAction label={limitsCopy.action} onPress={onSeeAllCategories} />}
        />
        {data.categoryLimits.length ? (
          data.categoryLimits.map((limit) => {
            const percent =
              limit.limitMinor > 0n ? Number((limit.spentMinor * 100n) / limit.limitMinor) : 0;
            return (
              <TouchableOpacity
                key={limit.id}
                accessibilityRole="button"
                onPress={() => onOpenCategory(limit.id)}
                activeOpacity={0.75}
                style={{ paddingVertical: 8, gap: 7 }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Typography variant="body" numberOfLines={1} style={{ flex: 1 }}>
                    {limit.icon ? `${limit.icon} ` : ''}
                    {limit.name}
                  </Typography>
                  <Typography variant="caption">{Math.round(percent)}%</Typography>
                </View>
                <Meter
                  value={Number(limit.spentMinor)}
                  max={Number(limit.limitMinor)}
                  warnAt={limit.alertPercent / 100}
                  thin
                />
                <Typography variant="caption">
                  {formatMinor(limit.spentMinor, limit.currency)} of{' '}
                  {formatMinor(limit.limitMinor, limit.currency)}
                </Typography>
              </TouchableOpacity>
            );
          })
        ) : (
          <FinanceEmptyState
            kind="budget"
            compact
            title={limitsCopy.emptyTitle}
            description={limitsCopy.emptyDescription}
            action={
              <Button size="sm" variant="outline" onPress={onSeeAllCategories}>
                {limitsCopy.emptyAction}
              </Button>
            }
          />
        )}
      </Card>
    </View>
  );
}
