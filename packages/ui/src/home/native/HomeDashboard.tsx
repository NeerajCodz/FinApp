import React from 'react';
import { View } from 'react-native';
import { HomeFlowLimits } from './HomeFlowLimits';
import { HomeGoalsCategories } from './HomeGoalsCategories';
import { HomeLists } from './HomeLists';
import { HomeGroupsBills } from './HomeGroupsBills';
import { HomeHeader } from './HomeHeader';
import { HomeMetrics } from './HomeMetrics';
import { HomePeople } from './HomePeople';
import { HomeRecent } from './HomeRecent';
import type { HomeDashboardProps } from '../types';

/** Same sections, order and copy as the web dashboard (see `homeSectionOrder`), stacked for phones. */
export function HomeDashboard(props: HomeDashboardProps) {
  return (
    <View style={{ gap: 12 }}>
      <HomeHeader {...props} />
      <HomeMetrics
        data={props.data}
        currency={props.currency}
        onOpenCategories={props.onSeeAllCategories}
        onOpenGoals={props.onSeeAllGoals}
        onOpenBills={props.onSeeAllBills}
        onOpenGroups={props.onSeeAllGroups}
      />
      <HomeFlowLimits
        data={props.data}
        currency={props.currency}
        onOpenAnalytics={props.onOpenAnalytics}
        onOpenCategory={props.onOpenCategory}
        onSeeAllCategories={props.onSeeAllCategories}
      />
      <HomePeople
        people={props.people}
        loading={props.peopleLoading}
        currency={props.currency}
        error={props.peopleError}
        onOpenPerson={props.onOpenPerson}
      />
      <HomeRecent
        data={props.data}
        currency={props.currency}
        onOpenTransaction={props.onOpenTransaction}
        onSeeAll={props.onSeeAllTransactions}
      />
      <HomeGroupsBills
        data={props.data}
        currency={props.currency}
        onOpenGroup={props.onOpenGroup}
        onSeeAllGroups={props.onSeeAllGroups}
        onSeeAllBills={props.onSeeAllBills}
      />
      <HomeGoalsCategories
        data={props.data}
        currency={props.currency}
        onOpenGoal={props.onOpenGoal}
        onSeeAllGoals={props.onSeeAllGoals}
        onOpenCategory={props.onOpenCategory}
        onSeeAllCategories={props.onSeeAllCategories}
      />
      <HomeLists
        lists={props.lists}
        loading={props.listsLoading ?? false}
        onOpen={props.onOpenList}
        onSeeAll={props.onSeeAllLists}
        onCreate={props.onCreateList}
      />
    </View>
  );
}
