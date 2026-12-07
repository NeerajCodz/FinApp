import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ListMusic,
  ReceiptText,
  Target,
  Wallet,
} from 'lucide-react';
import { formatMinor } from '@convex/shared/money';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const copy = homeCopy.metrics;

export function HomeMetrics({
  data,
  currency,
  onOpenCategories,
  onOpenGoals,
  onOpenBills,
  onOpenLists,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenCategories: () => void;
  onOpenGoals: () => void;
  onOpenBills: () => void;
  onOpenLists: () => void;
}) {
  const items = [
    {
      ...copy.balance,
      value: formatMinor(data.balanceMinor, currency),
      icon: Wallet,
      kind: 'balance',
    },
    {
      ...copy.spent,
      value: formatMinor(data.spentMinor, currency),
      icon: ArrowDownRight,
      kind: 'expense',
    },
    {
      ...copy.income,
      value: formatMinor(data.incomeMinor, currency),
      icon: ArrowUpRight,
      kind: 'income',
    },
    {
      ...copy.net,
      value: formatMinor(data.netMinor, currency),
      icon: ArrowUpRight,
      kind: 'net',
    },
    {
      label: copy.bills.label,
      value: formatMinor(data.upcomingBillsMinor, currency),
      note: copy.bills.note(data.upcomingBillsCount),
      icon: CalendarClock,
      kind: 'bills',
    },
  ];
  const shortcuts = [
    { label: 'Categories', icon: ReceiptText, onPress: onOpenCategories },
    { label: 'Goals', icon: Target, onPress: onOpenGoals },
    { label: 'Bills', icon: CalendarClock, onPress: onOpenBills },
    { label: 'Lists', icon: ListMusic, onPress: onOpenLists },
  ];
  return (
    <div className="finance-home-summary">
      <section className="finance-home-metrics" aria-label={copy.label}>
        {items.map(({ label, value, note, icon: Icon, kind }) => (
          <article className={`finance-home-metric finance-home-metric-${kind}`} key={label}>
            <div className="finance-home-metric-top">
              <span>{label}</span>
              <Icon size={16} aria-hidden="true" />
            </div>
            <strong title={value}>{value}</strong>
            <small>{note}</small>
          </article>
        ))}
      </section>
      <nav className="finance-home-shortcuts" aria-label="Quick access">
        {shortcuts.map(({ label, icon: Icon, onPress }) => (
          <button className="finance-home-shortcut" key={label} type="button" onClick={onPress}>
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
