import React from 'react';
import { View } from 'react-native';
import { Pressable, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@finapp/ui/finance/money';
import { Meter } from '../../charts/native';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';
import {
  HomeEmptyAction,
  HomeHeadingAction,
  HomePanel,
  HomeSectionHeading,
} from './HomeSectionHeading';

const limitsCopy = homeCopy.categoryLimits;

/** Unified Category limits panel: monthly limits with spending progress, or period spend fallback. */
export function HomeCategoryLimits({
  data,
  currency,
  onOpenCategory,
  onSeeAllCategories,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
}) {
  const { tokens } = useTheme();
  const maxCategory = data.categories.reduce(
    (maximum, category) => Math.max(maximum, Number(category.amountMinor)),
    0,
  );
  return (
    <HomePanel>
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
            <Pressable
              key={limit.id}
              accessibilityRole="button"
              onPress={() => onOpenCategory(limit.id)}
              style={({ pressed }) => ({ paddingVertical: 8, gap: 7, opacity: pressed ? 0.75 : 1 })}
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
            </Pressable>
          );
        })
      ) : data.categories.length ? (
        data.categories.map((category) => {
          const percent = maxCategory
            ? Math.max(0, (Number(category.amountMinor) / maxCategory) * 100)
            : 0;
          return (
            <Pressable
              key={category.id}
              accessibilityRole="button"
              onPress={() => onOpenCategory(category.id)}
              style={({ pressed }) => ({
                minHeight: 52,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 12,
                  backgroundColor: tokens.surfaceSubtle,
                }}
              >
                <Typography variant="body">{category.icon || '•'}</Typography>
              </View>
              <View style={{ flex: 1, gap: 5 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Typography variant="body" numberOfLines={1} style={{ flex: 1 }}>
                    {category.name}
                  </Typography>
                  <Typography variant="small">
                    {formatMinor(category.amountMinor, currency)}
                  </Typography>
                </View>
                <View
                  style={{
                    height: 6,
                    borderRadius: 999,
                    backgroundColor: tokens.surfaceSubtle,
                    overflow: 'hidden',
                  }}
                >
                  <View
                    style={{
                      width: `${percent}%`,
                      height: '100%',
                      borderRadius: 999,
                      backgroundColor: tokens.primary,
                    }}
                  />
                </View>
              </View>
            </Pressable>
          );
        })
      ) : (
        <FinanceEmptyState
          kind="budget"
          compact
          title={limitsCopy.emptyTitle}
          description={limitsCopy.emptyDescription}
          action={<HomeEmptyAction label={limitsCopy.emptyAction} onPress={onSeeAllCategories} />}
        />
      )}
    </HomePanel>
  );
}
