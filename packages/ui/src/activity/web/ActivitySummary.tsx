'use client';
import React, { type CSSProperties } from 'react';
import { ArrowLeftRight, CreditCard, FileText, Wallet } from 'lucide-react';
import type { TransactionComparison } from '../../finance/transactionComparison';
import styles from './ActivitySummary.module.css';

export type ActivityMetric = {
  label: string;
  value: string;
  color: string;
  spark: readonly number[];
  icon?: 'spent' | 'income' | 'net' | 'transactions';
  delta?: TransactionComparison | null;
  subtitle?: string;
};

export function ActivitySummary({ metrics }: { metrics: readonly ActivityMetric[] }) {
  const icons = { spent: CreditCard, income: Wallet, net: ArrowLeftRight, transactions: FileText };
  return (
    <section className={styles.grid} aria-label="Activity summary">
      {metrics.map((metric) => {
        const Icon = icons[metric.icon ?? 'transactions'];
        const color = { '--metric-color': metric.color } as CSSProperties;
        const caption = metric.delta?.label ?? metric.subtitle;
        return (
          <article key={metric.label} className={styles.metric} style={color}>
            <div className={styles.top}>
              <span className={styles.icon} aria-hidden="true">
                <Icon size={20} />
              </span>
              <div className={styles.copy}>
                <p className={styles.label}>{metric.label}</p>
                <p className={styles.value}>{metric.value}</p>
              </div>
            </div>
            <div className={styles.bottom}>
              {caption ? (
                <p className={styles.delta} data-tone={metric.delta?.tone ?? 'neutral'}>
                  {caption}
                </p>
              ) : (
                <span />
              )}
              <div className={styles.spark} aria-hidden="true">
                {metric.spark.slice(-6).map((height, index) => (
                  <span key={index} style={{ height: `${Math.min(100, Math.max(0, height))}%` }} />
                ))}
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
