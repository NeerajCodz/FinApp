import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getAnalyticsCalendarDate,
  getAnalyticsCustomRange,
  type AnalyticsPeriod,
} from '@convex/analytics/domain';
import {
  computeAnalyticsRange,
  deriveAccountOptions,
  deriveAnalyticsDashboard,
  deriveCategoryOptions,
  deriveCurrencyOptions,
  formatAnalyticsCsv,
  formatCustomRangeTitle,
  formatRangeTitle,
  type AnalyticsAccountRecord,
  type AnalyticsCategoryChartType,
  type AnalyticsCategoryRecord,
  type AnalyticsCustomRange,
  type AnalyticsDailyChartType,
  type AnalyticsGroupRecord,
  type AnalyticsRecurringRuleRecord,
  type AnalyticsSettlementRecord,
  type AnalyticsTransactionRecord,
  type AnalyticsType,
} from './model';
import {
  parseBreakdownQuery,
  resolveAnalyticsBreakdown,
  type AnalyticsBreakdownRawQuery,
} from './breakdown';

export function useAnalyticsRangeState(
  timeZone: string,
  options?: { deferInitialTimestamp?: boolean },
) {
  const [period, setPeriod] = useState<AnalyticsPeriod>('month');
  const [customRange, setCustomRange] = useState<AnalyticsCustomRange | null>(null);
  const [referenceAt, setReferenceAt] = useState<number | null>(() =>
    options?.deferInitialTimestamp ? null : Date.now(),
  );
  useEffect(() => {
    if (referenceAt === null) setReferenceAt(Date.now());
  }, [referenceAt]);

  const range = useMemo(
    () =>
      referenceAt === null
        ? null
        : computeAnalyticsRange(period, referenceAt, timeZone, customRange),
    [customRange, period, referenceAt, timeZone],
  );
  const rangeLabel = !range
    ? 'Loading range'
    : customRange
      ? formatCustomRangeTitle(customRange.startAt, customRange.endAt, timeZone)
      : formatRangeTitle(range.startAt, range.endAt, period, timeZone);
  const rangeStartDate = getAnalyticsCalendarDate(
    customRange?.startAt ?? range?.startAt ?? Date.now(),
    timeZone,
  );
  const rangeEndDate = getAnalyticsCalendarDate(
    customRange
      ? Math.max(customRange.startAt, customRange.endAt - 1)
      : range
        ? Math.max(range.startAt, range.endAt - 1)
        : Date.now(),
    timeZone,
  );
  const onPeriodChange = useCallback((value: string) => {
    setPeriod(value as AnalyticsPeriod);
    setCustomRange(null);
    setReferenceAt(Date.now());
  }, []);
  const onRangeApply = useCallback(
    (startDate: string, endDate: string) =>
      setCustomRange(getAnalyticsCustomRange(startDate, endDate, timeZone)),
    [timeZone],
  );
  const onPrevious = useCallback(() => {
    if (!range) return;
    if (customRange) {
      const duration = customRange.endAt - customRange.startAt;
      setCustomRange({ startAt: customRange.startAt - duration, endAt: customRange.startAt });
    } else setReferenceAt(range.previousStartAt + 1);
  }, [customRange, range]);
  const onNext = useCallback(() => {
    if (!range) return;
    if (customRange) {
      const duration = customRange.endAt - customRange.startAt;
      setCustomRange({ startAt: customRange.endAt, endAt: customRange.endAt + duration });
    } else setReferenceAt(range.endAt);
  }, [customRange, range]);
  const onToday = useCallback(() => {
    setCustomRange(null);
    setReferenceAt(Date.now());
  }, []);

  return {
    period,
    customRange,
    referenceAt,
    range,
    rangeLabel,
    rangeStartDate,
    rangeEndDate,
    onPeriodChange,
    onRangeApply,
    onPrevious,
    onNext,
    onToday,
  };
}

export type AnalyticsRangeState = ReturnType<typeof useAnalyticsRangeState>;

export type UseAnalyticsDashboardInput = {
  timeZone: string;
  defaultCurrency: string;
  transactions: readonly AnalyticsTransactionRecord[];
  rangeTransactions?: readonly AnalyticsTransactionRecord[];
  categories: readonly AnalyticsCategoryRecord[];
  accounts: readonly AnalyticsAccountRecord[];
  groups: readonly AnalyticsGroupRecord[];
  settlements: readonly AnalyticsSettlementRecord[];
  recurringRules: readonly AnalyticsRecurringRuleRecord[];
  ready?: boolean;
  deferInitialTimestamp?: boolean;
  rangeState?: AnalyticsRangeState;
};

export function useAnalyticsDashboard(input: UseAnalyticsDashboardInput) {
  const internalRange = useAnalyticsRangeState(input.timeZone, {
    deferInitialTimestamp: input.deferInitialTimestamp,
  });
  const activeRange = input.rangeState ?? internalRange;
  const [selectedCurrency, setSelectedCurrency] = useState('');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<AnalyticsType>('all');
  const [categoryChartType, setCategoryChartType] = useState<AnalyticsCategoryChartType>('donut');
  const [dailyChartType, setDailyChartType] = useState<AnalyticsDailyChartType>('bars');

  const {
    accounts,
    categories,
    defaultCurrency,
    groups,
    rangeTransactions,
    ready,
    recurringRules,
    settlements,
    timeZone,
    transactions,
  } = input;

  const currencies = useMemo(
    () =>
      deriveCurrencyOptions({
        defaultCurrency,
        selectedCurrency,
        transactions,
        rangeTransactions,
        accounts,
        recurringRules,
        groups,
        settlements,
      }),
    [
      accounts,
      defaultCurrency,
      groups,
      rangeTransactions,
      recurringRules,
      selectedCurrency,
      settlements,
      transactions,
    ],
  );
  const currency =
    selectedCurrency && currencies.includes(selectedCurrency)
      ? selectedCurrency
      : defaultCurrency && currencies.includes(defaultCurrency)
        ? defaultCurrency
        : (currencies[0] ?? 'INR');
  const accountOptions = useMemo(
    () => deriveAccountOptions(accounts, currency, defaultCurrency),
    [accounts, currency, defaultCurrency],
  );
  const categoryOptions = useMemo(() => deriveCategoryOptions(categories), [categories]);
  const model = useMemo(
    () =>
      deriveAnalyticsDashboard({
        period: activeRange.period,
        range: activeRange.range,
        referenceAt: activeRange.referenceAt,
        currency,
        defaultCurrency,
        timeZone,
        accountFilter,
        categoryFilter,
        typeFilter,
        transactions,
        rangeTransactions,
        categories,
        accounts,
        groups,
        settlements,
        recurringRules,
        ready,
      }),
    [
      activeRange.period,
      activeRange.range,
      activeRange.referenceAt,
      accountFilter,
      accounts,
      categories,
      categoryFilter,
      currency,
      defaultCurrency,
      groups,
      rangeTransactions,
      ready,
      recurringRules,
      settlements,
      timeZone,
      transactions,
      typeFilter,
    ],
  );
  const onCurrencyChange = useCallback((value: string) => {
    setSelectedCurrency(value);
    setAccountFilter('all');
  }, []);
  const onTypeChange = useCallback((value: string) => setTypeFilter(value as AnalyticsType), []);
  const onCategoryChartTypeChange = useCallback(
    (value: string) => setCategoryChartType(value as AnalyticsCategoryChartType),
    [],
  );
  const onDailyChartTypeChange = useCallback(
    (value: string) => setDailyChartType(value as AnalyticsDailyChartType),
    [],
  );
  const buildCsv = useCallback(
    () =>
      formatAnalyticsCsv(model.postedCurrentTransactions, model.accountById, model.categoryById),
    [model.accountById, model.categoryById, model.postedCurrentTransactions],
  );

  return {
    ...activeRange,
    ...model,
    currency,
    currencies,
    accountFilter,
    accountOptions,
    categoryFilter,
    categoryOptions,
    typeFilter,
    categoryChartType,
    dailyChartType,
    onCurrencyChange,
    onAccountChange: setAccountFilter,
    onCategoryChange: setCategoryFilter,
    onTypeChange,
    onCategoryChartTypeChange,
    onDailyChartTypeChange,
    buildCsv,
  };
}

export function useAnalyticsBreakdown(input: {
  rawQuery: AnalyticsBreakdownRawQuery | null;
  defaultCurrency: string;
  timeZone: string;
  transactions: readonly AnalyticsTransactionRecord[];
  categories: readonly AnalyticsCategoryRecord[];
  accounts: readonly AnalyticsAccountRecord[];
  ready?: boolean;
}) {
  const { accounts, categories, defaultCurrency, rawQuery, ready, timeZone, transactions } = input;
  const query = useMemo(
    () => parseBreakdownQuery(rawQuery, defaultCurrency),
    [rawQuery, defaultCurrency],
  );
  const result = useMemo(
    () => resolveAnalyticsBreakdown({ query, transactions, categories, accounts, timeZone, ready }),
    [accounts, categories, ready, timeZone, transactions, query],
  );
  return { query, result };
}
