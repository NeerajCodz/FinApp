export type HomeRecord = Record<string, unknown> & {
  id?: string;
  _id?: string;
  cloudId?: string;
};

export type HomeBucket = {
  startAt: number;
  endAt: number;
  amountMinor: bigint;
  incomeMinor: bigint;
  label: string;
};

export type HomeTransactionItem = {
  id: string;
  title: string;
  category?: string;
  categoryIcon?: string;
  currency: string;
  amountMinor: bigint;
  type: string;
  status?: string;
  occurredAt: number;
  hasTime: boolean;
  timeZone?: string;
  groupId?: string;
};

export type HomeDashboardData = {
  balanceMinor: bigint;
  spentMinor: bigint;
  incomeMinor: bigint;
  netMinor: bigint;
  upcomingBillsMinor: bigint;
  upcomingBillsCount: number;
  cashFlow: HomeBucket[];
  cashFlowRanges: { week: HomeBucket[]; month: HomeBucket[]; year: HomeBucket[] };
  /** Categories with a monthly limit (their budget), most used first: this month's usage. */
  categoryLimits: Array<{
    id: string;
    name: string;
    icon?: string;
    spentMinor: bigint;
    limitMinor: bigint;
    currency: string;
    alertPercent: number;
  }>;
  upcomingBills: Array<{
    id: string;
    name: string;
    amountMinor: bigint;
    currency: string;
    nextOccurrence: number;
  }>;
  goals: Array<{
    id: string;
    name: string;
    savedMinor: bigint;
    targetMinor: bigint;
    currency: string;
    targetDate?: number;
  }>;
  categories: Array<{ id: string; name: string; icon?: string; amountMinor: bigint }>;
  groups: Array<{
    id: string;
    name: string;
    currency: string;
    memberCount: number;
    spentMinor: bigint;
  }>;
  transactions: HomeTransactionItem[];
};

export type HomeDashboardInput = {
  now: number;
  startAt: number;
  endAt: number;
  currency: string;
  timeZone?: string;
  accountId?: string;
  search?: string;
  accounts: readonly HomeRecord[];
  transactions: readonly HomeRecord[];
  categories: readonly HomeRecord[];
  groups: readonly HomeRecord[];
  groupMembers: readonly HomeRecord[];
  recurringRules: readonly HomeRecord[];
  goals: readonly HomeRecord[];
  goalContributions: readonly HomeRecord[];
};

export type HomeRecentTransactionsInput = Pick<
  HomeDashboardInput,
  'currency' | 'timeZone' | 'accountId' | 'search' | 'accounts' | 'transactions' | 'categories'
>;

function recordId(record: HomeRecord): string {
  return String(record.id ?? record._id ?? record.cloudId ?? '');
}

function aliases(record: HomeRecord): string[] {
  return [record.id, record._id, record.cloudId].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
}

function accountAliases(record: HomeRecord): string[] {
  const clientId = typeof record.clientId === 'string' ? record.clientId : '';
  return [...new Set([...aliases(record), ...(clientId ? [clientId] : [])])];
}

function isAnalyticsAccount(account: HomeRecord): boolean {
  return (
    account.isIncludedInTotal === true &&
    (account.includeInAnalytics === undefined || account.includeInAnalytics === true) &&
    account.archivedAt === undefined &&
    account.trashedAt === undefined &&
    account.purgingAt === undefined
  );
}

function amount(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}

function isPosted(transaction: HomeRecord): boolean {
  return transaction.status === 'posted' && transaction.deletedAt === undefined;
}

function addNestedBigInt(
  index: Map<string, Map<string, bigint>>,
  outerKey: string,
  innerKey: string,
  delta: bigint,
) {
  let byInner = index.get(outerKey);
  if (!byInner) {
    byInner = new Map<string, bigint>();
    index.set(outerKey, byInner);
  }
  byInner.set(innerKey, (byInner.get(innerKey) ?? 0n) + delta);
}

function resolveAccountScope(
  accounts: readonly HomeRecord[],
  currency: string,
  accountId?: string,
) {
  // A partial account must not be treated as included. Multiple local/cloud copies can
  // overlap in their aliases, so an excluded or corrupt copy taints the whole identity.
  const accountKeys = accounts.map(accountAliases);
  const excludedAccountAliases = new Set<string>();
  accounts.forEach((account, index) => {
    if (!isAnalyticsAccount(account))
      for (const key of accountKeys[index] ?? []) excludedAccountAliases.add(key);
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const keys of accountKeys) {
      if (!keys.some((key) => excludedAccountAliases.has(key))) continue;
      for (const key of keys) {
        if (!excludedAccountAliases.has(key)) {
          excludedAccountAliases.add(key);
          changed = true;
        }
      }
    }
  }
  const analyticsAccountAliases = new Set(
    accountKeys.flat().filter((key) => !excludedAccountAliases.has(key)),
  );
  const isKnownAnalyticsAccount = (id: unknown) =>
    typeof id === 'string' && id.length > 0 && analyticsAccountAliases.has(id);
  const selectedAccounts = accounts.filter(
    (account) =>
      account.currency === currency &&
      account.archivedAt === undefined &&
      account.trashedAt === undefined &&
      account.purgingAt === undefined &&
      account.isIncludedInTotal === true &&
      (accountId
        ? isAnalyticsAccount(account) &&
          accountAliases(account).includes(accountId) &&
          isKnownAnalyticsAccount(accountId)
        : true),
  );
  const selectedAccountAliases = new Set(selectedAccounts.flatMap(accountAliases));
  return { isKnownAnalyticsAccount, selectedAccounts, selectedAccountAliases };
}

function buildCategoryAliasMap(categories: readonly HomeRecord[]): Map<string, HomeRecord> {
  const categoryByAlias = new Map<string, HomeRecord>();
  for (const category of categories)
    for (const key of aliases(category)) categoryByAlias.set(key, category);
  return categoryByAlias;
}

function mapHomeTransactionItem(
  transaction: HomeRecord,
  categoryByAlias: ReadonlyMap<string, HomeRecord>,
  currency: string,
  timeZone: string | undefined,
): HomeTransactionItem {
  const category = categoryByAlias.get(String(transaction.categoryId ?? ''));
  return {
    id: recordId(transaction),
    title: typeof transaction.title === 'string' ? transaction.title : 'Transaction',
    category: typeof category?.name === 'string' ? category.name : undefined,
    categoryIcon: typeof category?.icon === 'string' ? category.icon : undefined,
    currency: typeof transaction.currency === 'string' ? transaction.currency : currency,
    amountMinor: amount(transaction.amountMinor),
    type: typeof transaction.type === 'string' ? transaction.type : 'expense',
    status: typeof transaction.status === 'string' ? transaction.status : undefined,
    occurredAt: Number(transaction.occurredAt ?? 0),
    hasTime: transaction.hasTime === true,
    timeZone,
    groupId: typeof transaction.groupId === 'string' ? transaction.groupId : undefined,
  };
}

function matchesTransactionSearch(
  transaction: HomeRecord,
  categoryByAlias: ReadonlyMap<string, HomeRecord>,
  search: string,
): boolean {
  const category = categoryByAlias.get(String(transaction.categoryId ?? ''));
  const fields = [transaction.title, transaction.merchant, transaction.note, category?.name];
  return fields.some(
    (value) => typeof value === 'string' && value.toLocaleLowerCase().includes(search),
  );
}

function insertTopRecent(
  top: Array<{ transaction: HomeRecord; occurredAt: number }>,
  transaction: HomeRecord,
  occurredAt: number,
  limit: number,
) {
  let insertAt = top.length;
  while (insertAt > 0 && occurredAt > top[insertAt - 1]!.occurredAt) {
    insertAt -= 1;
  }
  if (insertAt < limit) {
    top.splice(insertAt, 0, { transaction, occurredAt });
    if (top.length > limit) top.pop();
  }
}

function selectRecentTransactions(
  transactions: readonly HomeRecord[],
  categoryByAlias: ReadonlyMap<string, HomeRecord>,
  currency: string,
  timeZone: string | undefined,
  searchInput: string | undefined,
  limit = 5,
): HomeTransactionItem[] {
  const search = searchInput?.trim().toLocaleLowerCase() ?? '';
  const top: Array<{ transaction: HomeRecord; occurredAt: number }> = [];
  for (const transaction of transactions) {
    if (transaction.deletedAt !== undefined || transaction.status === 'voided') continue;
    const occurredAt = Number(transaction.occurredAt ?? 0);
    if (top.length === limit && occurredAt <= top[limit - 1]!.occurredAt) continue;
    if (search && !matchesTransactionSearch(transaction, categoryByAlias, search)) continue;
    insertTopRecent(top, transaction, occurredAt, limit);
  }
  return top.map(({ transaction }) =>
    mapHomeTransactionItem(transaction, categoryByAlias, currency, timeZone),
  );
}

export function filterHomeRecentTransactions(
  input: HomeRecentTransactionsInput,
): HomeTransactionItem[] {
  const { isKnownAnalyticsAccount, selectedAccountAliases } = resolveAccountScope(
    input.accounts,
    input.currency,
    input.accountId,
  );
  const categoryByAlias = buildCategoryAliasMap(input.categories);
  const search = input.search?.trim().toLocaleLowerCase() ?? '';
  const limit = 5;
  const top: Array<{ transaction: HomeRecord; occurredAt: number }> = [];
  for (const transaction of input.transactions) {
    if (
      transaction.deletedAt !== undefined ||
      transaction.status === 'voided' ||
      transaction.currency !== input.currency ||
      !isKnownAnalyticsAccount(transaction.accountId) ||
      (transaction.type === 'transfer' &&
        !isKnownAnalyticsAccount(transaction.transferAccountId)) ||
      (input.accountId &&
        !selectedAccountAliases.has(String(transaction.accountId ?? '')) &&
        !(
          transaction.type === 'transfer' &&
          selectedAccountAliases.has(String(transaction.transferAccountId ?? ''))
        ))
    )
      continue;
    const occurredAt = Number(transaction.occurredAt ?? 0);
    if (top.length === limit && occurredAt <= top[limit - 1]!.occurredAt) continue;
    if (search && !matchesTransactionSearch(transaction, categoryByAlias, search)) continue;
    insertTopRecent(top, transaction, occurredAt, limit);
  }
  return top.map(({ transaction }) =>
    mapHomeTransactionItem(transaction, categoryByAlias, input.currency, input.timeZone),
  );
}

function dailyCashFlowBuckets(start: Date, count: number, label: 'weekday' | 'day'): HomeBucket[] {
  return Array.from({ length: count }, (_, index) => {
    const bucketStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return {
      startAt: bucketStart.getTime(),
      endAt: new Date(
        bucketStart.getFullYear(),
        bucketStart.getMonth(),
        bucketStart.getDate() + 1,
      ).getTime(),
      amountMinor: 0n,
      incomeMinor: 0n,
      label:
        label === 'weekday'
          ? bucketStart.toLocaleDateString(undefined, { weekday: 'short' })
          : String(bucketStart.getDate()),
    };
  });
}

function addCashFlowTransaction(bucket: HomeBucket | undefined, transaction: HomeRecord) {
  if (!bucket) return;
  if (transaction.type === 'expense') bucket.amountMinor += amount(transaction.amountMinor);
  if (transaction.type === 'refund') bucket.amountMinor -= amount(transaction.amountMinor);
  if (transaction.type === 'income') bucket.incomeMinor += amount(transaction.amountMinor);
}

export function buildHomeDashboard(input: HomeDashboardInput): HomeDashboardData {
  const { isKnownAnalyticsAccount, selectedAccounts, selectedAccountAliases } = resolveAccountScope(
    input.accounts,
    input.currency,
    input.accountId,
  );
  const accountTransactions = input.transactions.filter(
    (transaction) =>
      isKnownAnalyticsAccount(transaction.accountId) &&
      (transaction.type !== 'transfer' || isKnownAnalyticsAccount(transaction.transferAccountId)) &&
      (!input.accountId ||
        selectedAccountAliases.has(String(transaction.accountId ?? '')) ||
        (transaction.type === 'transfer' &&
          selectedAccountAliases.has(String(transaction.transferAccountId ?? '')))),
  );
  const transactions = accountTransactions.filter(
    (transaction) => transaction.currency === input.currency,
  );
  const periodTransactions = transactions.filter(
    (transaction) =>
      isPosted(transaction) &&
      typeof transaction.occurredAt === 'number' &&
      transaction.occurredAt >= input.startAt &&
      transaction.occurredAt < input.endAt,
  );

  let balanceMinor = selectedAccounts.reduce(
    (total, account) => total + amount(account.balanceMinor ?? account.openingBalanceMinor),
    0n,
  );
  for (const transaction of input.transactions) {
    if (
      transaction.currency !== input.currency ||
      typeof transaction.clientUpdatedAt !== 'number' ||
      !isPosted(transaction)
    )
      continue;
    const sourceSelected = selectedAccountAliases.has(String(transaction.accountId ?? ''));
    const destinationSelected =
      transaction.type === 'transfer' &&
      selectedAccountAliases.has(String(transaction.transferAccountId ?? ''));
    if (!sourceSelected && !destinationSelected) continue;
    const transactionAmount = amount(transaction.amountMinor);
    if (sourceSelected)
      balanceMinor +=
        transaction.type === 'expense' || transaction.type === 'transfer'
          ? // A group expense with other payers charges only the owner's part.
            -(transaction.accountAmountMinor === undefined
              ? transactionAmount
              : amount(transaction.accountAmountMinor))
          : transactionAmount;
    if (destinationSelected) balanceMinor += transactionAmount;
  }

  const categoryByAlias = buildCategoryAliasMap(input.categories);
  let spentMinor = 0n;
  let incomeMinor = 0n;
  const categoryTotals = new Map<string, { name: string; icon?: string; amountMinor: bigint }>();
  for (const transaction of periodTransactions) {
    if (transaction.type === 'expense' || transaction.type === 'refund') {
      const value = amount(transaction.amountMinor) * (transaction.type === 'refund' ? -1n : 1n);
      spentMinor += value;
      const category = categoryByAlias.get(String(transaction.categoryId ?? ''));
      const id = category ? recordId(category) : '__uncategorized__';
      const total = categoryTotals.get(id) ?? {
        name: typeof category?.name === 'string' ? category.name : 'Uncategorized',
        icon: typeof category?.icon === 'string' ? category.icon : undefined,
        amountMinor: 0n,
      };
      total.amountMinor += value;
      categoryTotals.set(id, total);
    } else if (transaction.type === 'income') incomeMinor += amount(transaction.amountMinor);
  }

  const now = new Date(input.now);
  const year = now.getFullYear();
  const month = now.getMonth();
  const cashFlow: HomeBucket[] = Array.from({ length: 12 }, (_, monthIndex) => ({
    startAt: new Date(year, monthIndex, 1).getTime(),
    endAt: new Date(year, monthIndex + 1, 1).getTime(),
    amountMinor: 0n,
    incomeMinor: 0n,
    label: new Date(year, monthIndex, 1).toLocaleDateString(undefined, { month: 'short' }),
  }));
  const monthStart = new Date(year, month, 1);
  const weekStart = new Date(year, month, now.getDate() - now.getDay());
  const monthCashFlow = dailyCashFlowBuckets(
    monthStart,
    new Date(year, month + 1, 0).getDate(),
    'day',
  );
  const weekCashFlow = dailyCashFlowBuckets(weekStart, 7, 'weekday');
  const weekStartDay = Date.UTC(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate());
  for (const transaction of transactions) {
    if (!isPosted(transaction) || typeof transaction.occurredAt !== 'number') continue;
    const date = new Date(transaction.occurredAt);
    if (date.getFullYear() === year) addCashFlowTransaction(cashFlow[date.getMonth()], transaction);
    const dayIndex = Math.floor(
      (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - weekStartDay) / 86_400_000,
    );
    addCashFlowTransaction(weekCashFlow[dayIndex], transaction);
    if (date.getFullYear() === year && date.getMonth() === month)
      addCashFlowTransaction(monthCashFlow[date.getDate() - 1], transaction);
  }

  // Category limits use the calendar month in UTC, like the server's limit queries and alerts.
  const limitStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const limitEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const eligibleLimitCategories = input.categories.filter(
    (category) =>
      category.archivedAt === undefined &&
      category.monthlyLimitMinor !== undefined &&
      category.monthlyLimitMinor !== null &&
      amount(category.monthlyLimitMinor) > 0n &&
      (typeof category.limitCurrency !== 'string' || category.limitCurrency === input.currency),
  );
  const limitSpentByCategory = new Map<string, Map<string, bigint>>();
  if (eligibleLimitCategories.length > 0) {
    const limitCategoryAliases = new Set<string>();
    for (const category of eligibleLimitCategories)
      for (const key of aliases(category)) limitCategoryAliases.add(key);
    for (const transaction of accountTransactions) {
      const occurredAt = Number(transaction.occurredAt ?? 0);
      if (
        !isPosted(transaction) ||
        (transaction.type !== 'expense' && transaction.type !== 'refund') ||
        typeof transaction.currency !== 'string' ||
        typeof transaction.categoryId !== 'string' ||
        occurredAt < limitStart ||
        occurredAt >= limitEnd ||
        !limitCategoryAliases.has(transaction.categoryId)
      )
        continue;
      const delta =
        amount(
          input.accountId && transaction.accountAmountMinor !== undefined
            ? transaction.accountAmountMinor
            : transaction.amountMinor,
        ) * (transaction.type === 'refund' ? -1n : 1n);
      addNestedBigInt(limitSpentByCategory, transaction.categoryId, transaction.currency, delta);
    }
  }
  const categoryLimits = eligibleLimitCategories
    .map((category) => {
      const currency =
        typeof category.limitCurrency === 'string' ? category.limitCurrency : input.currency;
      let spent = 0n;
      for (const key of new Set(aliases(category))) {
        spent += limitSpentByCategory.get(key)?.get(currency) ?? 0n;
      }
      return {
        id: recordId(category),
        name: typeof category.name === 'string' ? category.name : 'Category',
        icon: typeof category.icon === 'string' ? category.icon : undefined,
        spentMinor: spent,
        limitMinor: amount(category.monthlyLimitMinor),
        currency,
        alertPercent:
          typeof category.limitAlertPercent === 'number' ? category.limitAlertPercent : 80,
      };
    })
    .sort(
      (left, right) =>
        Number((right.spentMinor * 10_000n) / right.limitMinor) -
        Number((left.spentMinor * 10_000n) / left.limitMinor),
    )
    .slice(0, 3);

  const accountByAlias = new Map<string, HomeRecord>();
  for (const account of input.accounts)
    for (const key of accountAliases(account)) accountByAlias.set(key, account);
  const upcomingRules = input.recurringRules
    .filter((rule) => {
      const template =
        rule.template && typeof rule.template === 'object' ? (rule.template as HomeRecord) : {};
      const nextOccurrence = Number(rule.nextOccurrence ?? 0);
      return (
        rule.enabled === true &&
        template.type === 'expense' &&
        nextOccurrence >= input.now &&
        nextOccurrence < input.now + 30 * 86_400_000 &&
        (template.currency ??
          accountByAlias.get(String(template.accountId ?? ''))?.currency ??
          input.currency) === input.currency &&
        (template.accountId === undefined || isKnownAnalyticsAccount(template.accountId)) &&
        (!input.accountId ||
          !template.accountId ||
          selectedAccountAliases.has(String(template.accountId)))
      );
    })
    .sort((left, right) => Number(left.nextOccurrence ?? 0) - Number(right.nextOccurrence ?? 0));
  const upcomingBills = upcomingRules.slice(0, 4).map((rule) => {
    const template =
      rule.template && typeof rule.template === 'object' ? (rule.template as HomeRecord) : {};
    return {
      id: recordId(rule),
      name: typeof rule.name === 'string' ? rule.name : 'Recurring bill',
      amountMinor: amount(template.amountMinor),
      currency: typeof template.currency === 'string' ? template.currency : input.currency,
      nextOccurrence: Number(rule.nextOccurrence ?? 0),
    };
  });
  const upcomingBillsMinor = upcomingRules.reduce((total, rule) => {
    const template =
      rule.template && typeof rule.template === 'object' ? (rule.template as HomeRecord) : {};
    return total + amount(template.amountMinor);
  }, 0n);

  const contributionByGoal = new Map<string, bigint>();
  for (const contribution of input.goalContributions) {
    if (contribution.deletedAt !== undefined) continue;
    if ((contribution.currency ?? input.currency) !== input.currency) continue;
    const goalId = String(contribution.goalId ?? '');
    contributionByGoal.set(
      goalId,
      (contributionByGoal.get(goalId) ?? 0n) + amount(contribution.amountMinor),
    );
  }
  const goals = input.goals
    .filter(
      (goal) =>
        goal.archivedAt === undefined &&
        goal.completedAt === undefined &&
        (goal.currency ?? input.currency) === input.currency,
    )
    .map((goal) => ({
      id: recordId(goal),
      name: typeof goal.name === 'string' ? goal.name : 'Savings goal',
      savedMinor: aliases(goal).reduce(
        (total, key) => total + (contributionByGoal.get(key) ?? 0n),
        0n,
      ),
      targetMinor: amount(goal.targetAmountMinor),
      currency: typeof goal.currency === 'string' ? goal.currency : input.currency,
      targetDate: typeof goal.targetDate === 'number' ? goal.targetDate : undefined,
    }))
    .sort((left, right) => {
      const leftProgress =
        left.targetMinor > 0n ? Number((left.savedMinor * 100n) / left.targetMinor) : 0;
      const rightProgress =
        right.targetMinor > 0n ? Number((right.savedMinor * 100n) / right.targetMinor) : 0;
      return rightProgress - leftProgress;
    })
    .slice(0, 3);

  const groupByAlias = new Map<string, HomeRecord>();
  for (const group of input.groups) {
    for (const key of aliases(group)) {
      if (!groupByAlias.has(key)) groupByAlias.set(key, group);
    }
  }
  const membersByGroup = new Map<string, Set<string>>();
  for (const member of input.groupMembers) {
    const group = typeof member.groupId === 'string' ? groupByAlias.get(member.groupId) : undefined;
    const memberId = String(member.memberId ?? member.userId ?? '');
    if (!group || !memberId) continue;
    const id = recordId(group);
    const members = membersByGroup.get(id) ?? new Set<string>();
    members.add(memberId);
    membersByGroup.set(id, members);
  }
  const activeGroups = input.groups.filter((group) => group.archivedAt === undefined);
  const groupSpentByAlias = new Map<string, Map<string, bigint>>();
  if (activeGroups.length > 0) {
    const activeGroupAliases = new Set<string>();
    for (const group of activeGroups) for (const key of aliases(group)) activeGroupAliases.add(key);
    for (const transaction of accountTransactions) {
      if (
        transaction.groupId == null ||
        (transaction.type !== 'expense' && transaction.type !== 'refund') ||
        !isPosted(transaction) ||
        typeof transaction.currency !== 'string'
      )
        continue;
      const groupKey = String(transaction.groupId);
      if (!activeGroupAliases.has(groupKey)) continue;
      const delta = amount(transaction.amountMinor) * (transaction.type === 'refund' ? -1n : 1n);
      addNestedBigInt(groupSpentByAlias, groupKey, transaction.currency, delta);
    }
  }
  const groups = activeGroups
    .map((group) => {
      const id = recordId(group);
      const currency = typeof group.currency === 'string' ? group.currency : input.currency;
      let spentMinor = 0n;
      for (const key of new Set(aliases(group))) {
        spentMinor += groupSpentByAlias.get(key)?.get(currency) ?? 0n;
      }
      return {
        id,
        name: typeof group.name === 'string' ? group.name : 'Shared group',
        currency,
        memberCount: (membersByGroup.get(id) ?? new Set()).size,
        spentMinor,
      };
    })
    .sort((left, right) =>
      right.spentMinor > left.spentMinor
        ? 1
        : right.spentMinor < left.spentMinor
          ? -1
          : left.name.localeCompare(right.name),
    )
    .slice(0, 3);

  const categories = [...categoryTotals.entries()]
    .map(([id, category]) => ({ id, ...category }))
    .sort((left, right) =>
      left.amountMinor === right.amountMinor
        ? left.name.localeCompare(right.name)
        : left.amountMinor > right.amountMinor
          ? -1
          : 1,
    )
    .slice(0, 4);
  const recentTransactions = selectRecentTransactions(
    transactions,
    categoryByAlias,
    input.currency,
    input.timeZone,
    input.search,
  );

  return {
    balanceMinor,
    spentMinor,
    incomeMinor,
    netMinor: incomeMinor - spentMinor,
    upcomingBillsMinor,
    upcomingBillsCount: upcomingRules.length,
    cashFlow,
    cashFlowRanges: { week: weekCashFlow, month: monthCashFlow, year: cashFlow },
    categoryLimits,
    upcomingBills,
    goals,
    categories,
    groups,
    transactions: recentTransactions,
  };
}
