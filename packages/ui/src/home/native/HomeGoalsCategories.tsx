import React from 'react';
import { View } from 'react-native';
import { ArrowUpRight, PiggyBank } from '@finapp/ui/icons/native';
import { Pressable, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@finapp/ui/finance/money';
import { CategoryIcon } from '@finapp/ui/finance';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';
import {
  HomeEmptyAction,
  HomeHeadingAction,
  HomePanel,
  HomeSectionHeading,
} from './HomeSectionHeading';

const goalsCopy = homeCopy.goals;
const categoriesCopy = homeCopy.categories;

export function HomeGoalsCategories({
  data,
  currency,
  onOpenGoal,
  onSeeAllGoals,
  onOpenCategory,
  onSeeAllCategories,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenGoal: (id: string) => void;
  onSeeAllGoals: () => void;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
}) {
  const { tokens } = useTheme();
  const maxCategory = data.categories.reduce(
    (maximum, category) => Math.max(maximum, Number(category.amountMinor)),
    0,
  );
  return (
    <View style={{ gap: 12 }}>
      <HomePanel>
        <HomeSectionHeading
          eyebrow={goalsCopy.eyebrow}
          title={goalsCopy.title}
          action={<HomeHeadingAction label={goalsCopy.action} onPress={onSeeAllGoals} />}
        />
        {data.goals.length ? (
          data.goals.map((goal) => {
            const progress =
              goal.targetMinor > 0n
                ? Math.min(100, Number((goal.savedMinor * 100n) / goal.targetMinor))
                : 0;
            return (
              <Pressable
                key={goal.id}
                accessibilityRole="button"
                onPress={() => onOpenGoal(goal.id)}
                style={({ pressed }) => ({
                  minHeight: 62,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingVertical: 6,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <View
                  style={{
                    width: 35,
                    height: 35,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 11,
                    backgroundColor: tokens.surfaceSubtle,
                  }}
                >
                  <PiggyBank size={17} color={tokens.primary} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
                    <Typography variant="bodyLarge" numberOfLines={1} style={{ flex: 1 }}>
                      {goal.name}
                    </Typography>
                    <Typography variant="caption">{Math.round(progress)}%</Typography>
                  </View>
                  <View
                    style={{
                      height: 5,
                      borderRadius: 4,
                      backgroundColor: tokens.surfaceSubtle,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        width: `${progress}%`,
                        height: '100%',
                        borderRadius: 4,
                        backgroundColor: tokens.primary,
                      }}
                    />
                  </View>
                  <Typography variant="caption">
                    {formatMinor(goal.savedMinor, goal.currency || currency)} of{' '}
                    {formatMinor(goal.targetMinor, goal.currency || currency)}
                  </Typography>
                </View>
                <ArrowUpRight size={14} color={tokens.foregroundMuted} />
              </Pressable>
            );
          })
        ) : (
          <FinanceEmptyState
            kind="goal"
            compact
            title={goalsCopy.emptyTitle}
            description={goalsCopy.emptyDescription}
            action={<HomeEmptyAction label={goalsCopy.emptyAction} onPress={onSeeAllGoals} />}
          />
        )}
      </HomePanel>
      <HomePanel>
        <HomeSectionHeading
          eyebrow={categoriesCopy.eyebrow}
          title={categoriesCopy.title}
          action={<HomeHeadingAction label={categoriesCopy.action} onPress={onSeeAllCategories} />}
        />
        {data.categories.length ? (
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
                  minHeight: 58,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <CategoryIcon label={category.name} icon={category.icon} />
                <View style={{ flex: 1, gap: 5 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
                    <Typography variant="bodyLarge" numberOfLines={1} style={{ flex: 1 }}>
                      {category.name}
                    </Typography>
                    <Typography variant="small" numberOfLines={1}>
                      {formatMinor(category.amountMinor, currency)}
                    </Typography>
                  </View>
                  <View
                    style={{
                      height: 4,
                      borderRadius: 4,
                      backgroundColor: tokens.surfaceSubtle,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        width: `${percent}%`,
                        height: '100%',
                        borderRadius: 4,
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
            kind="category"
            compact
            title={categoriesCopy.emptyTitle}
            description={categoriesCopy.emptyDescription}
            action={
              <HomeEmptyAction label={categoriesCopy.emptyAction} onPress={onSeeAllCategories} />
            }
          />
        )}
      </HomePanel>
    </View>
  );
}
