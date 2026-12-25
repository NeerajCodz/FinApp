export type StarterCategoryKey =
  'food' | 'groceries' | 'transport' | 'bills' | 'shopping' | 'health' | 'salary' | 'other-income';

export type StarterCategoryDefinition = {
  readonly key: StarterCategoryKey;
  readonly name: string;
  readonly kind: 'expense' | 'income';
  readonly icon: string;
  readonly color: string;
};

export const DEFAULT_STARTER_EXPENSE_KEY: StarterCategoryKey = 'food';
export const DEFAULT_STARTER_INCOME_KEY: StarterCategoryKey = 'salary';

export const STARTER_CATEGORIES: readonly StarterCategoryDefinition[] = [
  {
    key: 'food',
    name: 'Food & Dining',
    kind: 'expense',
    icon: 'lucide:Utensils',
    color: '#D97706',
  },
  {
    key: 'groceries',
    name: 'Groceries',
    kind: 'expense',
    icon: 'lucide:ShoppingCart',
    color: '#16A34A',
  },
  {
    key: 'transport',
    name: 'Transport',
    kind: 'expense',
    icon: 'lucide:Car',
    color: '#2563EB',
  },
  {
    key: 'bills',
    name: 'Bills & Utilities',
    kind: 'expense',
    icon: 'lucide:ReceiptText',
    color: '#7C3AED',
  },
  {
    key: 'shopping',
    name: 'Shopping',
    kind: 'expense',
    icon: 'lucide:ShoppingBag',
    color: '#DB2777',
  },
  {
    key: 'health',
    name: 'Health',
    kind: 'expense',
    icon: 'lucide:HeartPulse',
    color: '#DC2626',
  },
  {
    key: 'salary',
    name: 'Salary',
    kind: 'income',
    icon: 'lucide:Briefcase',
    color: '#0D9488',
  },
  {
    key: 'other-income',
    name: 'Other Income',
    kind: 'income',
    icon: 'lucide:Coins',
    color: '#059669',
  },
] as const;

function hash32(input: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Derives a deterministic, RFC 4122 UUIDv4-shaped clientId for a user's starter category.
 * Using the same (userId, key) across retries or devices always yields the same clientId.
 */
export function starterCategoryClientId(userId: string, key: StarterCategoryKey): string {
  const input = `finapp:starter-category:v1:${userId}:${key}`;
  const words = [
    hash32(input, 0x9e3779b9),
    hash32(input, 0x85ebca6b),
    hash32(input, 0xc2b2ae35),
    hash32(input, 0x27d4eb2f),
  ];
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 4; i += 1) {
    const word = words[i]!;
    bytes[i * 4] = (word >>> 24) & 0xff;
    bytes[i * 4 + 1] = (word >>> 16) & 0xff;
    bytes[i * 4 + 2] = (word >>> 8) & 0xff;
    bytes[i * 4 + 3] = word & 0xff;
  }
  // Set version 4 and RFC 4122 variant bits so clientId validators accept it.
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function starterCategoryMutationId(userId: string, key: StarterCategoryKey): string {
  return `starter-category:v1:${userId}:${key}`;
}

export function starterDefaultCategoryMutationId(
  userId: string,
  transactionType: 'expense' | 'income',
): string {
  return `starter-default-category:v1:${userId}:${transactionType}`;
}

export function isStarterCategoryClientId(userId: string, clientId: string | undefined): boolean {
  if (!clientId) return false;
  const normalized = clientId.toLowerCase();
  return STARTER_CATEGORIES.some(
    (starter) => starterCategoryClientId(userId, starter.key) === normalized,
  );
}

export function isStarterDefaultCategoryMutationId(
  userId: string,
  clientMutationId: string | undefined,
): boolean {
  return (
    clientMutationId === starterDefaultCategoryMutationId(userId, 'expense') ||
    clientMutationId === starterDefaultCategoryMutationId(userId, 'income')
  );
}
