'use client';

import React from 'react';
import { ArrowRight, BarChart3, Plus, Tag } from 'lucide-react';
import { Button, Heading, PageHeader, SearchField } from '@finapp/ui/web';
import { formatMinor } from '../money';
import { CategoryIcon } from './CategoryIcon';
import styles from './CategoriesOverview.module.css';
import { Meter } from '../../charts/web';
import { FinanceEmptyState } from './FinanceEmptyState';
import {
  categoryActivityDateLabel,
  categoryOverviewFilters,
  useCategoriesOverviewViewModel,
  type CategoriesOverviewProps,
} from '../useCategoriesOverviewViewModel';

export type {
  CategoriesOverviewProps,
  CategoryOverviewItem,
} from '../useCategoriesOverviewViewModel';

function percent(spent: bigint, limit?: bigint) {
  if (!limit || limit <= 0n) return 0;
  return Math.min(100, Number((spent * 100n) / limit));
}

export function CategoriesOverview({
  items,
  defaultCurrency,
  loading = false,
  error,
  onOpenCategory,
  onAddCategory,
  onOpenAnalytics,
}: CategoriesOverviewProps) {
  const { filter, setFilter, query, setQuery, summary, visible, recentSpendLabel } =
    useCategoriesOverviewViewModel(items, defaultCurrency);

  return (
    <div className={styles.page}>
      <PageHeader
        className={styles.header}
        title="Categories"
        subtitle={
          <p className={styles.lede}>
            Organize your spending and income, one clear view at a time.
          </p>
        }
        actionsClassName={styles.actions}
        actions={
          <>
            <SearchField
              className={styles.search}
              value={query}
              onChangeText={setQuery}
              placeholder="Search categories"
              accessibilityLabel="Search categories"
              iconSize={17}
            />
            <Button variant="outline" onPress={onOpenAnalytics} className={styles.analyticsAction}>
              <BarChart3 size={16} aria-hidden="true" />
              Category analytics
            </Button>
            <Button onPress={onAddCategory}>
              <Plus size={17} aria-hidden="true" />
              Add category
            </Button>
          </>
        }
      />

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <section className={styles.summary} aria-label="Category totals">
        <Summary label="Active categories" value={summary.total} hint="Available now" tone="lime" />
        <Summary
          label="Categories with limits"
          value={summary.limited}
          hint="Monthly limits set"
          tone="warning"
        />
        <Summary
          label="Spent in last 30 days"
          value={recentSpendLabel}
          hint={defaultCurrency}
          tone="expense"
        />
        <Summary
          label="No recent activity"
          value={summary.inactive}
          hint="In the last 30 days"
          tone="income"
        />
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <div>
            <Heading level={2} variant="heading">
              Your categories
            </Heading>
            <p>Track this month’s activity, set limits, and open a category for more detail.</p>
          </div>
          <div className={styles.filters} role="group" aria-label="Filter categories">
            {categoryOverviewFilters.map((item) => (
              <button
                key={item.value}
                type="button"
                className={filter === item.value ? styles.activeFilter : undefined}
                aria-pressed={filter === item.value}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className={styles.status} role="status">
            Loading your categories…
          </div>
        ) : items.length === 0 ? (
          <FinanceEmptyState
            kind="category"
            title="No categories yet"
            description="Give income and spending a clear place to land. Create a category to make your activity easier to understand."
            action={<Button onPress={onAddCategory}>Add category</Button>}
          />
        ) : visible.length === 0 ? (
          <FinanceEmptyState
            kind="search"
            compact
            title="No matching categories"
            description={
              query ? 'Try another search or category filter.' : 'No categories match this filter.'
            }
          />
        ) : (
          <div className={styles.tableWrap}>
            <div className={styles.tableHead} aria-hidden="true">
              <span>Category</span>
              <span>Kind</span>
              <span>This month</span>
              <span>Limit</span>
              <span>Last activity</span>
              <span />
            </div>
            <div className={styles.rows}>
              {visible.map((item) => {
                const activePercent = percent(item.monthSpentMinor, item.monthlyLimitMinor);
                const isOver =
                  item.monthlyLimitMinor !== undefined &&
                  item.monthSpentMinor > item.monthlyLimitMinor;
                return (
                  <button
                    className={styles.row}
                    key={item.id}
                    type="button"
                    onClick={() => onOpenCategory(item.id)}
                  >
                    <span className={styles.categoryName}>
                      <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>
                        <CategoryIcon label={item.name} icon={item.icon} />
                      </span>
                      <span>
                        <strong>{item.name}</strong>
                        <small>
                          {item.transactionCount}{' '}
                          {item.transactionCount === 1 ? 'transaction' : 'transactions'} this month
                        </small>
                      </span>
                    </span>
                    <span
                      className={`${styles.kind} ${item.kind === 'income' ? styles.income : styles.expense}`}
                    >
                      {item.kind}
                    </span>
                    <span
                      className={`${styles.amount} ${item.kind === 'income' ? styles.incomeAmount : styles.expenseAmount}`}
                    >
                      {formatMinor(
                        item.kind === 'income' ? item.monthReceivedMinor : item.monthSpentMinor,
                        item.currency,
                      )}
                    </span>
                    <span className={styles.limitCell}>
                      {item.monthlyLimitMinor === undefined ? (
                        <span className={styles.muted}>No limit</span>
                      ) : (
                        <Meter
                          value={Number(item.monthSpentMinor)}
                          max={Number(item.monthlyLimitMinor)}
                          warnAt={(item.limitAlertPercent ?? 80) / 100}
                          label={`${isOver ? 'Over · ' : ''}${activePercent}% of ${formatMinor(item.monthlyLimitMinor, item.currency)}`}
                          thin
                          decorative
                        />
                      )}
                    </span>
                    <span className={styles.activity}>
                      {categoryActivityDateLabel(item.lastActivityAt)}
                    </span>
                    <ArrowRight size={17} className={styles.arrow} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <aside className={styles.note}>
        <span className={styles.noteIcon}>
          <Tag size={17} aria-hidden="true" />
        </span>
        <div>
          <strong>Keep limits close to your habits</strong>
          <p>Category limits use the currency and monthly amount saved with each category.</p>
        </div>
        <button type="button" onClick={onOpenAnalytics}>
          Explore activity <ArrowRight size={15} aria-hidden="true" />
        </button>
      </aside>
    </div>
  );
}

function Summary({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string | number;
  hint: string;
  tone: string;
}) {
  return (
    <article className={styles.metric} data-tone={tone}>
      <span className={styles.metricMark}>
        <Tag size={17} aria-hidden="true" />
      </span>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{hint}</small>
      </div>
    </article>
  );
}
