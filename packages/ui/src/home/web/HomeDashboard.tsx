import React from 'react';
import { HomeCategoryLimits } from './HomeCategoryLimits';
import { HomeHeader } from './HomeHeader';
import { HomeMetrics } from './HomeMetrics';
import { HomeRecent } from './HomeRecent';
import { HomeRecurring } from './HomeRecurring';
import type { HomeDashboardProps } from '../types';

export function HomeDashboard(props: HomeDashboardProps) {
  return (
    <div className="finance-home-dashboard">
      <HomeHeader {...props} />
      <HomeMetrics data={props.data} currency={props.currency} />
      <HomeRecent
        data={props.data}
        currency={props.currency}
        onOpenTransaction={props.onOpenTransaction}
        onSeeAll={props.onSeeAllTransactions}
      />
      <div className="finance-home-pair">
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
      </div>
    </div>
  );
}
