import React from 'react';
import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import { formatMinor } from '@convex/shared/money';
import { accountBalanceUnavailable } from '../../finance/accountBalances';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const copy = homeCopy.metrics;

export function HomeMetrics({ data, currency }: { data: HomeDashboardData; currency: string }) {
  const items = [
    {
      ...copy.balance,
      value:
        data.balanceMinor === null
          ? accountBalanceUnavailable
          : formatMinor(data.balanceMinor, currency),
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
    </div>
  );
}
