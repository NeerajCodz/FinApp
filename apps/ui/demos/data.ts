/**
 * Mock data shared by the demos and blocks. Money is in minor units (paise) as bigint, the same
 * shape the app stores. Dates are fixed so server and client renders match.
 */

export const CURRENCY = 'INR';
/** 15 May 2026, 10:30 UTC: a stable "now" for every demo. */
export const NOW = Date.UTC(2026, 4, 15, 10, 30);
const DAY = 86_400_000;

export const inr = (rupees: number) => BigInt(Math.round(rupees * 100));

export const formatInr = (rupees: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: CURRENCY,
    maximumFractionDigits: 0,
  }).format(rupees);

export const people = [
  { id: 'me', userId: 'me', name: 'You', avatarId: 'AV3' },
  { id: 'priya', userId: 'priya', name: 'Priya Nair', avatarId: 'AV21' },
  { id: 'sam', userId: 'sam', name: 'Sam Fernandes', avatarId: 'AV44' },
  { id: 'arjun', userId: 'arjun', name: 'Arjun Mehta', avatarId: 'AV67' },
  { id: 'lena', userId: 'lena', name: 'Lena Roy', avatarId: 'AV88' },
] as const;

export const accounts = [
  { id: 'hdfc', name: 'HDFC Savings', currency: CURRENCY, kind: 'Bank', balance: 512_000 },
  { id: 'icici', name: 'ICICI Credit', currency: CURRENCY, kind: 'Card', balance: -18_450 },
  { id: 'cash', name: 'Cash wallet', currency: CURRENCY, kind: 'Cash', balance: 4_200 },
] as const;

export const categories = [
  { id: 'food', name: 'Dining', icon: '🍜', spent: 8_400, limit: 10_000, count: 14 },
  { id: 'groceries', name: 'Groceries', icon: '🛒', spent: 11_250, limit: 12_000, count: 9 },
  { id: 'transport', name: 'Transport', icon: '🚕', spent: 3_120, limit: 6_000, count: 22 },
  { id: 'shopping', name: 'Shopping', icon: '🛍️', spent: 6_890, limit: 5_000, count: 4 },
  { id: 'bills', name: 'Bills', icon: '💡', spent: 4_600, limit: undefined, count: 3 },
  { id: 'coffee', name: 'Coffee', icon: '☕', spent: 1_840, limit: 2_500, count: 11 },
] as const;

export const transactions = [
  {
    id: 't1',
    title: 'Blue Tokai',
    category: 'Coffee',
    categoryIcon: '☕',
    account: 'HDFC Savings',
    amount: 420,
    type: 'expense' as const,
    at: NOW - 2 * 3_600_000,
  },
  {
    id: 't2',
    title: 'Salary',
    category: 'Income',
    categoryIcon: '💼',
    account: 'HDFC Savings',
    amount: 120_000,
    type: 'income' as const,
    at: NOW - 5 * 3_600_000,
  },
  {
    id: 't3',
    title: 'Dinner at Thalassa',
    category: 'Dining',
    categoryIcon: '🍜',
    account: 'ICICI Credit',
    amount: 4_200,
    type: 'expense' as const,
    at: NOW - DAY,
    semantic: 'split' as const,
  },
  {
    id: 't4',
    title: 'Move to savings',
    category: 'Transfer',
    categoryIcon: '🔁',
    account: 'HDFC Savings',
    amount: 25_000,
    type: 'transfer' as const,
    at: NOW - DAY - 3_600_000,
  },
  {
    id: 't5',
    title: 'Big Basket',
    category: 'Groceries',
    categoryIcon: '🛒',
    account: 'HDFC Savings',
    amount: 2_315,
    type: 'expense' as const,
    at: NOW - 2 * DAY,
  },
  {
    id: 't6',
    title: 'Uber',
    category: 'Transport',
    categoryIcon: '🚕',
    account: 'ICICI Credit',
    amount: 286,
    type: 'expense' as const,
    at: NOW - 2 * DAY - 7_200_000,
  },
] as const;

export const weekLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const monthLabels = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May'] as const;
export const spendByMonth = [38_200, 41_900, 36_400, 44_100, 39_800, 42_180];
export const incomeByMonth = [118_000, 120_000, 120_000, 126_500, 120_000, 132_000];
export const spendByWeekday = [1_240, 860, 2_310, 1_120, 3_480, 5_200, 2_640];
export const dailySpend = [
  620, 1_480, 300, 2_210, 950, 4_100, 1_830, 740, 1_120, 2_600, 380, 1_990, 3_050, 860, 1_210,
];

export const cumulative = (values: readonly number[]) =>
  values.reduce<number[]>((acc, value) => [...acc, (acc[acc.length - 1] ?? 0) + value], []);

export const cashFlowBuckets = monthLabels.map((label, index) => ({
  startAt: Date.UTC(2025, 11 + index, 1),
  endAt: Date.UTC(2025, 12 + index, 1),
  amountMinor: inr(spendByMonth[index]!),
  incomeMinor: inr(incomeByMonth[index]!),
  label,
}));

export const goals = [
  {
    id: 'g1',
    name: 'Japan trip',
    icon: '🗾',
    saved: 142_000,
    target: 220_000,
    date: NOW + 140 * DAY,
  },
  { id: 'g2', name: 'Emergency fund', icon: '🛟', saved: 300_000, target: 300_000 },
  {
    id: 'g3',
    name: 'New laptop',
    icon: '💻',
    saved: 38_500,
    target: 160_000,
    date: NOW + 210 * DAY,
  },
] as const;

export const heatmapRows = weekLabels.map((label, row) => ({
  label,
  values: Array.from({ length: 8 }, (_, column) =>
    Math.round(((row * 7 + column * 13) % 17) * 120 + (row > 4 ? 900 : 0)),
  ),
}));
export const heatmapColumns = ['6a', '9a', '12p', '3p', '6p', '9p', '12a', '3a'];
