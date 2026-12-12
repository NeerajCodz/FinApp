import React from 'react';
import { View } from 'react-native';
import { HomeCategoryLimits } from './HomeCategoryLimits';
import { HomeHeader } from './HomeHeader';
import { HomeMetrics } from './HomeMetrics';
import { HomeRecent } from './HomeRecent';
import { HomeRecurring } from './HomeRecurring';
import type { HomeDashboardProps } from '../types';

/** Same sections, order and copy as the web dashboard (see `homeSectionOrder`), stacked for phones. */
export function HomeDashboard(props: HomeDashboardProps) {
  return (
    <View style={{ gap: 12 }}>
      <HomeHeader {...props} />
      <HomeMetrics data={props.data} currency={props.currency} />
      <HomeRecent
        data={props.data}
        currency={props.currency}
        onOpenTransaction={props.onOpenTransaction}
        onSeeAll={props.onSeeAllTransactions}
      />
      <HomeRecurring
        data={props.data}
        currency={props.currency}
        onSeeAllBills={props.onSeeAllBills}
      />
      <HomeCategoryLimits
        data={props.data}
        currency={props.currency}
        onOpenCategory={props.onOpenCategory}
        onSeeAllCategories={props.onSeeAllCategories}
      />
    </View>
  );
}
