'use client';

import React from 'react';
import { BarChart3, ChevronRight, Plus } from 'lucide-react';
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
        subtitle="Manage income, spending, and monthly limits."
        actionsClassName={styles.actions}
        actions={
          <>
            <Button variant="outline" onPress={onOpenAnalytics}>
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

      <dl className={styles.summary} aria-label="Category totals">
        <Summary label="Active categories" value={summary.total} />
        <Summary label="With monthly limits" value={summary.limited} />
        <Summary label={`30-day spend (${defaultCurrency})`} value={recentSpendLabel} />
        <Summary label="Inactive in last 30 days" value={summary.inactive} />
      </dl>

      <section className={styles.panel}>
        <Heading level={2} variant="heading" className={styles.ledgerTitle}>
          Your categories
        </Heading>
        <div className={styles.toolbar}>
          <SearchField
            className={styles.search}
            value={query}
            onChangeText={setQuery}
            placeholder="Search categories"
            accessibilityLabel="Search categories"
          />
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
              <span className={styles.amount}>This month</span>
              <span>Limit</span>
              <span>Last activity</span>
              <span />
            </div>
            <ul className={styles.rows} role="list">
              {visible.map((item) => (
                <li key={item.id}>
                  <button
                    className={styles.row}
                    data-kind={item.kind}
                    type="button"
                    onClick={() => onOpenCategory(item.id)}
                  >
                    <span className={styles.categoryName}>
                      <span className={styles.icon} aria-hidden="true">
                        <CategoryIcon label={item.name} icon={item.icon} />
                      </span>
                      <span className={styles.identity}>
                        <strong>{item.name}</strong>
                        <small>
                          <span className={styles.kind}>{item.kind}</span>
                          {' · '}
                          {item.transactionCount}{' '}
                          {item.transactionCount === 1 ? 'transaction' : 'transactions'} this month
                        </small>
                      </span>
                    </span>
                    <span className={styles.amount}>
                      <span className={styles.cellLabel}>This month</span>
                      <strong>
                        {formatMinor(
                          item.kind === 'income' ? item.monthReceivedMinor : item.monthSpentMinor,
                          item.currency,
                        )}
                      </strong>
                    </span>
                    <div className={styles.limitCell}>
                      {item.monthlyLimitMinor === undefined ? (
                        'No limit'
                      ) : (
                        <Meter
                          value={Number(item.monthSpentMinor)}
                          max={Number(item.monthlyLimitMinor)}
                          warnAt={(item.limitAlertPercent ?? 80) / 100}
                          label={`${item.monthSpentMinor > item.monthlyLimitMinor ? 'Over · ' : ''}${percent(item.monthSpentMinor, item.monthlyLimitMinor)}% of ${formatMinor(item.monthlyLimitMinor, item.currency)} limit`}
                          thin
                          decorative
                        />
                      )}
                    </div>
                    <span className={styles.activity}>
                      {item.lastActivityAt !== undefined && (
                        <span className={styles.cellLabel}>Last activity</span>
                      )}
                      {categoryActivityDateLabel(item.lastActivityAt)}
                    </span>
                    <ChevronRight size={16} className={styles.arrow} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={styles.metric}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
