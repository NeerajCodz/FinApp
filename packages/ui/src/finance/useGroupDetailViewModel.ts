import { useMemo } from 'react';
import { simplifyDebts } from '@convex/splits/domain';
import type { BalanceMap, SettlePerson } from './groupSettle';

export type GroupDetailMember = {
  id: string;
  name: string;
  username?: string;
  avatarId?: string;
  avatarUrl?: string | null;
  role?: string;
  joinedAt?: number;
};

export type GroupDetailFormerMember = {
  id: string;
  name: string;
  avatarId?: string;
  leftAt: number;
};

export type GroupDetailActivity = {
  id: string;
  title: string;
  amountMinor: bigint;
  currency: string;
  date: string;
  occurredAt?: number;
  category?: string;
  account?: string;
  icon?: string;
  color?: string;
};

export type GroupDetailSettlement = {
  id: string;
  description: string;
  amountMinor: bigint;
  currency: string;
  date?: string;
  note?: string;
};

export type GroupDetailCategoryInsight = {
  category: string;
  currency: string;
  amount: bigint;
  percentage: number;
  icon?: string;
  color?: string;
};

export function mergeGroupDetailPeople(
  members: readonly GroupDetailMember[],
  formerMembers?: readonly GroupDetailFormerMember[],
): SettlePerson[] {
  return [
    ...members.map((member) => ({
      id: member.id,
      name: member.name,
      avatarUrl: member.avatarUrl,
      avatarId: member.avatarId,
    })),
    ...(formerMembers ?? [])
      .filter((former) => !members.some((member) => member.id === former.id))
      .map((former) => ({ ...former })),
  ];
}

export function deriveGroupCategoryInsights(
  activities: readonly GroupDetailActivity[],
): GroupDetailCategoryInsight[] {
  const totals = new Map<string, bigint>();
  const categories = new Map<
    string,
    { category: string; currency: string; amount: bigint; icon?: string; color?: string }
  >();
  for (const item of activities) {
    const amount = item.amountMinor < 0n ? -item.amountMinor : item.amountMinor;
    const category = item.category ?? 'Uncategorized';
    const key = `${item.currency}:${category}`;
    totals.set(item.currency, (totals.get(item.currency) ?? 0n) + amount);
    const previous = categories.get(key);
    if (previous) {
      previous.amount += amount;
    } else {
      categories.set(key, {
        category,
        currency: item.currency,
        amount,
        icon: item.icon,
        color: item.color,
      });
    }
  }
  return Array.from(categories.values()).map((category) => {
    const currencyTotal = totals.get(category.currency) ?? 0n;
    return {
      ...category,
      percentage: currencyTotal > 0n ? Number((category.amount * 100n) / currencyTotal) : 0,
    };
  });
}

export function deriveGroupDetailViewModel(params: {
  balanceStatus: 'loading' | 'unavailable' | 'ready';
  balanceError?: string;
  balances?: BalanceMap;
  members: readonly GroupDetailMember[];
  formerMembers?: readonly GroupDetailFormerMember[];
  activities: readonly GroupDetailActivity[];
  groupCurrency?: string;
}) {
  const ready = params.balanceStatus === 'ready' && !params.balanceError;
  const pendingLabel = params.balanceStatus === 'loading' ? 'Loading…' : '—';
  const people = mergeGroupDetailPeople(params.members, params.formerMembers);
  const transfers = params.balances ? simplifyDebts(params.balances) : [];
  const allSettled =
    ready && Boolean(params.balances) && Object.values(params.balances!).every((v) => v === 0n);
  const insights = deriveGroupCategoryInsights(params.activities);
  const currencyInsights = params.groupCurrency
    ? insights.filter((item) => item.currency === params.groupCurrency)
    : insights;
  const shownTotal = currencyInsights.reduce((sum, item) => sum + item.amount, 0n);

  return {
    ready,
    pendingLabel,
    people,
    transfers,
    allSettled,
    insights,
    currencyInsights,
    shownTotal,
  };
}

export function useGroupDetailViewModel(params: {
  balanceStatus: 'loading' | 'unavailable' | 'ready';
  balanceError?: string;
  balances?: BalanceMap;
  members: readonly GroupDetailMember[];
  formerMembers?: readonly GroupDetailFormerMember[];
  activities: readonly GroupDetailActivity[];
  groupCurrency?: string;
}) {
  const ready = params.balanceStatus === 'ready' && !params.balanceError;
  const pendingLabel = params.balanceStatus === 'loading' ? 'Loading…' : '—';
  const people = useMemo(
    () => mergeGroupDetailPeople(params.members, params.formerMembers),
    [params.formerMembers, params.members],
  );
  const transfers = useMemo(
    () => (params.balances ? simplifyDebts(params.balances) : []),
    [params.balances],
  );
  const allSettled =
    ready && Boolean(params.balances) && Object.values(params.balances!).every((v) => v === 0n);
  const insights = useMemo(
    () => deriveGroupCategoryInsights(params.activities),
    [params.activities],
  );
  const currencyInsights = useMemo(
    () =>
      params.groupCurrency
        ? insights.filter((item) => item.currency === params.groupCurrency)
        : insights,
    [insights, params.groupCurrency],
  );
  const shownTotal = useMemo(
    () => currencyInsights.reduce((sum, item) => sum + item.amount, 0n),
    [currencyInsights],
  );

  return {
    ready,
    pendingLabel,
    people,
    transfers,
    allSettled,
    insights,
    currencyInsights,
    shownTotal,
  };
}
