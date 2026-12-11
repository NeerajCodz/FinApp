/**
 * Icon data for the explorer. The FinApp icon set is `@finapp/ui/icons/native`: Lucide glyphs
 * under FinApp names with a `weight` prop. The web renders the same Lucide glyphs through
 * `lucide-react`, so each entry records the Lucide component it maps to.
 */

export interface FinappIcon {
  /** Export name in `@finapp/ui/icons/native`. */
  name: string;
  /** Lucide component name (identical in lucide-react and lucide-react-native). */
  lucide: string;
  tags: readonly string[];
}

export const FINAPP_ICONS: readonly FinappIcon[] = [
  { name: 'ArrowDownRight', lucide: 'ArrowDownRight', tags: ['expense', 'out'] },
  { name: 'ArrowLeft', lucide: 'ArrowLeft', tags: ['back'] },
  { name: 'ArrowLeftRight', lucide: 'ArrowLeftRight', tags: ['transfer'] },
  { name: 'ArrowRight', lucide: 'ArrowRight', tags: ['next'] },
  { name: 'ArrowUpRight', lucide: 'ArrowUpRight', tags: ['income', 'in'] },
  { name: 'Bell', lucide: 'Bell', tags: ['notifications'] },
  { name: 'CalendarClock', lucide: 'CalendarClock', tags: ['bills', 'due', 'recurring'] },
  { name: 'CalendarDays', lucide: 'CalendarDays', tags: ['date', 'recurring'] },
  { name: 'Car', lucide: 'Car', tags: ['transport', 'category'] },
  { name: 'CaretRight', lucide: 'ChevronRight', tags: ['chevron', 'disclosure'] },
  { name: 'ChartBar', lucide: 'ChartColumn', tags: ['analytics'] },
  { name: 'ChartLineUp', lucide: 'ChartNoAxesCombined', tags: ['analytics', 'trend'] },
  { name: 'ChatCircle', lucide: 'MessageCircle', tags: ['chat', 'message'] },
  { name: 'Check', lucide: 'Check', tags: ['done', 'confirm'] },
  { name: 'ClockCounterClockwise', lucide: 'History', tags: ['history', 'activity'] },
  { name: 'Coins', lucide: 'Coins', tags: ['money', 'cash'] },
  { name: 'ContactRound', lucide: 'ContactRound', tags: ['contact', 'people'] },
  { name: 'CurrencyDollar', lucide: 'CircleDollarSign', tags: ['money', 'currency'] },
  { name: 'Eye', lucide: 'Eye', tags: ['show', 'visible'] },
  { name: 'EyeOff', lucide: 'EyeOff', tags: ['hide', 'privacy'] },
  { name: 'Filter', lucide: 'Filter', tags: ['filter'] },
  { name: 'Gear', lucide: 'Settings', tags: ['settings'] },
  { name: 'Heart', lucide: 'Heart', tags: ['favourite', 'health'] },
  { name: 'House', lucide: 'House', tags: ['home', 'rent'] },
  { name: 'Info', lucide: 'Info', tags: ['help'] },
  { name: 'Landmark', lucide: 'Landmark', tags: ['bank', 'account'] },
  { name: 'List', lucide: 'List', tags: ['lists', 'transactions'] },
  { name: 'ListMusic', lucide: 'ListMusic', tags: ['lists', 'transactions'] },
  { name: 'LoaderCircle', lucide: 'LoaderCircle', tags: ['loading', 'spinner'] },
  { name: 'LockKey', lucide: 'KeyRound', tags: ['security', 'pin'] },
  { name: 'MagnifyingGlass', lucide: 'Search', tags: ['search'] },
  { name: 'MoreHorizontal', lucide: 'MoreHorizontal', tags: ['menu', 'overflow'] },
  { name: 'NotePencil', lucide: 'NotebookPen', tags: ['note', 'edit'] },
  { name: 'Palette', lucide: 'Palette', tags: ['theme', 'appearance'] },
  { name: 'Phone', lucide: 'Phone', tags: ['bills', 'contact'] },
  { name: 'PiggyBank', lucide: 'PiggyBank', tags: ['savings', 'goals'] },
  { name: 'Plus', lucide: 'Plus', tags: ['add', 'new'] },
  { name: 'ReceiptText', lucide: 'ReceiptText', tags: ['receipt', 'bill', 'split'] },
  { name: 'ShieldCheck', lucide: 'ShieldCheck', tags: ['security', 'verified'] },
  { name: 'ShoppingBag', lucide: 'ShoppingBag', tags: ['shopping', 'category'] },
  { name: 'Tags', lucide: 'Tags', tags: ['categories', 'labels'] },
  { name: 'Target', lucide: 'Target', tags: ['goal'] },
  { name: 'Trash2', lucide: 'Trash2', tags: ['trash', 'delete'] },
  { name: 'TrendDown', lucide: 'TrendingDown', tags: ['decrease'] },
  { name: 'TrendUp', lucide: 'TrendingUp', tags: ['increase'] },
  { name: 'TriangleAlert', lucide: 'TriangleAlert', tags: ['warning', 'error'] },
  { name: 'User', lucide: 'User', tags: ['person', 'profile'] },
  { name: 'UserCircle', lucide: 'UserCircle', tags: ['profile', 'account'] },
  { name: 'UsersThree', lucide: 'UsersRound', tags: ['group', 'people', 'split'] },
  { name: 'Utensils', lucide: 'Utensils', tags: ['food', 'dining', 'category'] },
  { name: 'Wallet', lucide: 'Wallet', tags: ['account', 'money'] },
  { name: 'X', lucide: 'X', tags: ['close', 'dismiss'] },
];

/** Aliases exported alongside the set. */
export const FINAPP_ICON_ALIASES: Readonly<Record<string, string>> = {
  ArrowsLeftRight: 'ArrowLeftRight',
};

export const ICON_WEIGHTS = ['light', 'regular', 'bold'] as const;
export type IconWeight = (typeof ICON_WEIGHTS)[number];

/** Same mapping as `withWeight` in `@finapp/ui/icons/native`. */
export function strokeForWeight(weight: IconWeight): number {
  return weight === 'bold' ? 2.2 : weight === 'light' ? 1.4 : 1.8;
}

export function searchIcons(query: string, icons: readonly FinappIcon[] = FINAPP_ICONS) {
  const q = query.trim().toLowerCase();
  if (!q) return icons.slice();
  return icons.filter(
    (icon) =>
      icon.name.toLowerCase().includes(q) ||
      icon.lucide.toLowerCase().includes(q) ||
      icon.tags.some((tag) => tag.includes(q)),
  );
}

export function iconImportSnippet(
  icon: FinappIcon,
  platform: 'web' | 'native',
  weight: IconWeight,
) {
  if (platform === 'native') {
    return `import { ${icon.name} } from '@finapp/ui/icons/native';\n\n<${icon.name} size={24} weight="${weight}" color={tokens.foreground} />`;
  }
  return `import { ${icon.lucide} } from 'lucide-react';\n\n<${icon.lucide} size={24} strokeWidth={${strokeForWeight(weight)}} color="currentColor" />`;
}
