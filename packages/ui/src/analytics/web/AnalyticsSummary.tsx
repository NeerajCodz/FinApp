'use client';

import type { CSSProperties } from 'react';
import { ArrowLeftRight, CreditCard, FileText, PiggyBank, Wallet } from 'lucide-react';
import styles from './Dashboard.module.css';

export type AnalyticsMetric = {
  label: string;
  value: string;
  color: string;
  detail?: string;
  icon?: 'spent' | 'income' | 'net' | 'savings' | 'transactions';
};

type AnalyticsSummaryProps = {
  metrics: AnalyticsMetric[];
};

const icons = {
  spent: CreditCard,
  income: Wallet,
  net: ArrowLeftRight,
  savings: PiggyBank,
  transactions: FileText,
};

export function AnalyticsSummary({ metrics }: AnalyticsSummaryProps) {
  return (
    <dl className={styles.summary} aria-label="Period totals">
      {metrics.map((item) => {
        const Icon = icons[item.icon ?? 'transactions'];
        const color = { '--metric-color': item.color } as CSSProperties;
        return (
          <div key={item.label} className={styles.metric} style={color}>
            <dt className={styles.label}>
              <Icon size={15} aria-hidden="true" />
              {item.label}
            </dt>
            <dd className={styles.value}>{item.value}</dd>
            {item.detail && <dd className={styles.detail}>{item.detail}</dd>}
          </div>
        );
      })}
    </dl>
  );
}
