'use client';

import React from 'react';
import { Avatar } from './fields';
import { Skeleton } from './display';
import styles from './visual.module.css';

/** Semantic colour families shared by tiles, pills and stats. */
export type VisualTone =
  'accent' | 'income' | 'expense' | 'split' | 'settlement' | 'warning' | 'destructive' | 'neutral';

const toneVariable: Record<VisualTone, { solid: string; soft: string }> = {
  accent: { solid: 'var(--finapp-primary)', soft: 'var(--finapp-primary-soft)' },
  income: { solid: 'var(--finapp-income)', soft: 'var(--finapp-income-soft)' },
  expense: { solid: 'var(--finapp-expense)', soft: 'var(--finapp-expense-soft)' },
  split: { solid: 'var(--finapp-split)', soft: 'var(--finapp-split-soft)' },
  settlement: { solid: 'var(--finapp-settlement)', soft: 'var(--finapp-settlement-soft)' },
  warning: { solid: 'var(--finapp-warning)', soft: 'var(--finapp-warning-soft)' },
  destructive: { solid: 'var(--finapp-destructive)', soft: 'var(--finapp-destructive-soft)' },
  neutral: { solid: 'var(--finapp-foreground-muted)', soft: 'var(--finapp-surface-raised)' },
};

const toneStyle = (tone: VisualTone, color?: string) =>
  ({
    '--tone': color ?? toneVariable[tone].solid,
    '--tone-soft': color
      ? `color-mix(in srgb, ${color} 14%, transparent)`
      : toneVariable[tone].soft,
  }) as React.CSSProperties;

/** Rounded, tinted well for an icon — the coloured "tile" from the reference designs. */
export function IconTile({
  children,
  tone = 'accent',
  color,
  size = 44,
  solid = false,
}: {
  children: React.ReactNode;
  tone?: VisualTone;
  color?: string;
  size?: number;
  solid?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={styles.iconTile}
      data-solid={solid || undefined}
      style={{ ...toneStyle(tone, color), width: size, height: size, borderRadius: size * 0.32 }}
    >
      {children}
    </span>
  );
}

export function StatusPill({ label, tone = 'neutral' }: { label: string; tone?: VisualTone }) {
  return (
    <span className={styles.pill} style={toneStyle(tone)}>
      <span className={styles.pillDot} />
      {label}
    </span>
  );
}

export function Sparkline({
  values,
  width = 88,
  height = 30,
  tone = 'accent',
}: {
  values: readonly number[];
  width?: number;
  height?: number;
  tone?: VisualTone;
}) {
  const id = React.useId().replace(/:/g, '');
  if (values.length < 2) return <span style={{ display: 'inline-block', width, height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const line = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - 3 - ((value - min) / range) * (height - 6);
      return `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const color = toneVariable[tone].solid;
  return (
    <svg aria-hidden="true" width={width} height={height}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity={0.28} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${line} L${width} ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

export function StatTile({
  label,
  value,
  icon,
  tone = 'accent',
  trend,
  series,
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  tone?: VisualTone;
  trend?: { label: string; direction: 'up' | 'down' | 'flat'; good?: boolean };
  series?: readonly number[];
  className?: string;
}) {
  const trendState = !trend
    ? undefined
    : trend.direction === 'flat'
      ? 'flat'
      : (trend.good ?? trend.direction === 'up')
        ? 'good'
        : 'bad';
  return (
    <div className={[styles.stat, className].filter(Boolean).join(' ')}>
      <div className={styles.statHeader}>
        {icon ? (
          <IconTile tone={tone} size={32}>
            {icon}
          </IconTile>
        ) : null}
        <span className={styles.statLabel}>{label}</span>
      </div>
      <div className={styles.statBody}>
        <div className={styles.statValue}>
          <strong>{value}</strong>
          {trend ? (
            <small data-trend={trendState}>
              {trend.direction === 'up' ? '▲ ' : trend.direction === 'down' ? '▼ ' : ''}
              {trend.label}
            </small>
          ) : null}
        </div>
        {series ? <Sparkline values={series} tone={tone} width={72} height={28} /> : null}
      </div>
    </div>
  );
}

export function AvatarStack({
  people,
  max = 4,
  size = 30,
}: {
  people: readonly { id: string; name: string; imageUrl?: string | null; avatarId?: string }[];
  max?: number;
  size?: number;
}) {
  const shown = people.slice(0, max);
  const overflow = people.length - shown.length;
  const initials = (name: string) =>
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join('') || '?';
  return (
    <span
      className={styles.stack}
      aria-label={`${people.length} ${people.length === 1 ? 'person' : 'people'}`}
      style={{ '--overlap': `${-size * 0.3}px` } as React.CSSProperties}
    >
      {shown.map((person) => (
        <span key={person.id} className={styles.stackItem} title={person.name}>
          <Avatar
            initials={initials(person.name)}
            size={size}
            imageUrl={person.imageUrl}
            avatarId={person.avatarId}
          />
        </span>
      ))}
      {overflow > 0 ? (
        <span className={styles.stackMore} style={{ width: size + 4, height: size + 4 }}>
          +{overflow}
        </span>
      ) : null}
    </span>
  );
}

export function HeroCard({
  children,
  tone = 'accent',
  className,
}: {
  children: React.ReactNode;
  tone?: VisualTone;
  className?: string;
}) {
  return (
    <section className={[styles.hero, className].filter(Boolean).join(' ')} style={toneStyle(tone)}>
      {children}
    </section>
  );
}

export function ListSkeleton({
  rows = 4,
  avatar = true,
  label = 'Loading',
}: {
  rows?: number;
  avatar?: boolean;
  label?: string;
}) {
  return (
    <div className={styles.skeletonList} role="progressbar" aria-label={label} aria-busy="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={styles.skeletonRow}>
          {avatar ? <Skeleton width={42} height={42} decorative /> : null}
          <div className={styles.skeletonLines}>
            <Skeleton width={index % 2 ? '55%' : '70%'} height={14} decorative />
            <Skeleton width="35%" height={11} decorative />
          </div>
          <Skeleton width={64} height={14} decorative />
        </div>
      ))}
    </div>
  );
}

export function ShellSkeleton({ label = 'Loading workspace' }: { label?: string }) {
  return (
    <div className={styles.skeletonStack} role="status" aria-label={label} aria-busy="true">
      <div className={styles.skeletonHeader}>
        <div className={styles.skeletonHeaderCopy}>
          <Skeleton width={112} height={11} decorative />
          <Skeleton width={180} height={30} decorative />
          <Skeleton width={220} height={14} decorative />
        </div>
        <div className={styles.skeletonControls}>
          <Skeleton width={128} height={38} decorative />
          <Skeleton width={120} height={38} decorative />
        </div>
      </div>
      <div className={styles.skeletonMetricGrid}>
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className={styles.skeletonCard}>
            <Skeleton width="55%" height={13} decorative />
            <Skeleton width={index % 2 ? '68%' : '78%'} height={28} decorative />
            <Skeleton width="48%" height={12} decorative />
          </div>
        ))}
      </div>
      <div className={styles.skeletonCard}>
        <div className={styles.skeletonCardHeader}>
          <Skeleton width={160} height={18} decorative />
          <Skeleton width={56} height={14} decorative />
        </div>
        <div className={styles.skeletonDividerList}>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className={styles.skeletonDividerRow}>
              <div className={styles.skeletonRow} style={{ flex: 1 }}>
                <Skeleton width={40} height={40} decorative />
                <div className={styles.skeletonLines}>
                  <Skeleton width={index % 2 ? '48%' : '62%'} height={14} decorative />
                  <Skeleton width="30%" height={11} decorative />
                </div>
              </div>
              <Skeleton width={72} height={14} decorative />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const DASHBOARD_METRIC_LABELS = [
  'Total balance',
  'Spent this period',
  'Income this period',
  'Net cash flow',
] as const;

export function DashboardSkeleton({
  label = 'Loading dashboard',
  showHeader = true,
  status,
}: {
  label?: string;
  showHeader?: boolean;
  status?: React.ReactNode;
}) {
  return (
    <div className={styles.skeletonStack} role="status" aria-label={label} aria-busy="true">
      {showHeader ? (
        <div className={styles.skeletonHeader}>
          <div className={styles.skeletonHeaderCopy}>
            <span className={styles.skeletonEyebrow}>PERSONAL FINANCE</span>
            <h1 className={styles.skeletonHeading}>Home</h1>
            <p className={styles.skeletonSubtitle}>Your money, clearly in view.</p>
          </div>
          <div className={styles.skeletonControls}>
            <Skeleton width={132} height={38} decorative />
            <Skeleton width={118} height={38} decorative />
            <Skeleton width={180} height={38} decorative />
          </div>
        </div>
      ) : null}
      {status ?? null}
      <div className={styles.skeletonMetricGrid}>
        {DASHBOARD_METRIC_LABELS.map((metricLabel, index) => (
          <div key={metricLabel} className={styles.skeletonCard}>
            <span className={styles.skeletonMetricLabel}>{metricLabel}</span>
            <Skeleton width={index === 0 ? '78%' : '68%'} height={28} decorative />
            <Skeleton width={index % 2 ? '54%' : '46%'} height={12} decorative />
          </div>
        ))}
      </div>
      <div className={styles.skeletonCard}>
        <div className={styles.skeletonCardHeader}>
          <h2 className={styles.skeletonCardTitle}>Recent transactions</h2>
          <Skeleton width={60} height={14} decorative />
        </div>
        <div className={styles.skeletonDividerList}>
          {[42, 34, 46, 38].map((widthPct, index) => (
            <div key={index} className={styles.skeletonDividerRow}>
              <div className={styles.skeletonRow} style={{ flex: 1 }}>
                <Skeleton width={40} height={40} decorative />
                <div className={styles.skeletonLines}>
                  <Skeleton width={`${widthPct}%`} height={14} decorative />
                  <Skeleton width="26%" height={11} decorative />
                </div>
              </div>
              <Skeleton width={index % 2 ? 68 : 80} height={14} decorative />
            </div>
          ))}
        </div>
      </div>
      <div className={styles.skeletonPair}>
        <div className={styles.skeletonCard}>
          <div className={styles.skeletonCardHeader}>
            <h2 className={styles.skeletonCardTitle}>Recurring</h2>
            <Skeleton width={52} height={14} decorative />
          </div>
          <div className={styles.skeletonDividerList}>
            {[50, 56, 44].map((widthPct, index) => (
              <div key={index} className={styles.skeletonDividerRow}>
                <div className={styles.skeletonRow} style={{ flex: 1 }}>
                  <Skeleton width={36} height={36} decorative />
                  <div className={styles.skeletonLines}>
                    <Skeleton width={`${widthPct}%`} height={14} decorative />
                    <Skeleton width="32%" height={11} decorative />
                  </div>
                </div>
                <Skeleton width={60} height={14} decorative />
              </div>
            ))}
          </div>
        </div>
        <div className={styles.skeletonCard}>
          <div className={styles.skeletonCardHeader}>
            <h2 className={styles.skeletonCardTitle}>Category limits</h2>
            <Skeleton width={52} height={14} decorative />
          </div>
          <div className={styles.skeletonMeterList}>
            {[46, 54, 40].map((widthPct, index) => (
              <div key={index} className={styles.skeletonMeter}>
                <div className={styles.skeletonMeterHead}>
                  <Skeleton width={`${widthPct}%`} height={14} decorative />
                  <Skeleton width={76} height={14} decorative />
                </div>
                <Skeleton width="100%" height={8} decorative />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CardListSkeleton({
  cards = 3,
  rows = 3,
  avatar = true,
  showHeader = true,
  columns = 1,
  label = 'Loading',
}: {
  cards?: number;
  rows?: number;
  avatar?: boolean;
  showHeader?: boolean;
  columns?: 1 | 2 | 3;
  label?: string;
}) {
  return (
    <div
      className={styles.skeletonCardGrid}
      data-columns={columns > 1 ? String(columns) : undefined}
      role="progressbar"
      aria-label={label}
      aria-busy="true"
    >
      {Array.from({ length: cards }, (_, cardIndex) => (
        <div key={cardIndex} className={styles.skeletonCard}>
          {showHeader ? (
            <div className={styles.skeletonCardHeader}>
              <Skeleton width={cardIndex % 2 ? '38%' : '46%'} height={18} decorative />
              <Skeleton width={64} height={14} decorative />
            </div>
          ) : null}
          <div className={styles.skeletonList}>
            {Array.from({ length: rows }, (_, rowIndex) => (
              <div key={rowIndex} className={styles.skeletonRow}>
                {avatar ? <Skeleton width={38} height={38} decorative /> : null}
                <div className={styles.skeletonLines}>
                  <Skeleton width={rowIndex % 2 ? '52%' : '68%'} height={14} decorative />
                  <Skeleton width="34%" height={11} decorative />
                </div>
                <Skeleton width={64} height={14} decorative />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
