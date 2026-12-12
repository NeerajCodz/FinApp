import React from 'react';
import { formatMinor } from '@convex/shared/money';
import { Meter } from '../../charts/web';
import { FinanceEmptyState } from '../../finance/web/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const limitsCopy = homeCopy.categoryLimits;

/** Unified Category limits panel: monthly limits with spending progress, or period spend fallback. */
export function HomeCategoryLimits({
  data,
  currency,
  onOpenCategory,
  onSeeAllCategories,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
}) {
  const maxCategory = data.categories.reduce(
    (maximum, category) => Math.max(maximum, Number(category.amountMinor)),
    0,
  );
  return (
    <section className="finance-home-panel finance-home-budget-panel">
      <div className="finance-home-section-heading">
        <div>
          <span className="finance-eyebrow">{limitsCopy.eyebrow}</span>
          <h2>{limitsCopy.title}</h2>
        </div>
        <button type="button" onClick={onSeeAllCategories}>
          {limitsCopy.action}
        </button>
      </div>
      {data.categoryLimits.length ? (
        <div className="finance-home-budget-list">
          {data.categoryLimits.map((limit) => {
            const percent =
              limit.limitMinor > 0n ? Number((limit.spentMinor * 100n) / limit.limitMinor) : 0;
            return (
              <button
                className="finance-home-budget"
                key={limit.id}
                type="button"
                onClick={() => onOpenCategory(limit.id)}
              >
                <span className="finance-home-budget-row">
                  <span>
                    {limit.icon ? `${limit.icon} ` : ''}
                    {limit.name}
                  </span>
                  <span>{Math.round(percent)}%</span>
                </span>
                <Meter
                  value={Number(limit.spentMinor)}
                  max={Number(limit.limitMinor)}
                  warnAt={limit.alertPercent / 100}
                  thin
                  decorative
                />
                <small>
                  {formatMinor(limit.spentMinor, limit.currency)} of{' '}
                  {formatMinor(limit.limitMinor, limit.currency)}
                </small>
              </button>
            );
          })}
        </div>
      ) : data.categories.length ? (
        <div className="finance-home-category-list">
          {data.categories.map((category) => {
            const percent = maxCategory
              ? Math.max(0, (Number(category.amountMinor) / maxCategory) * 100)
              : 0;
            return (
              <button
                className="finance-home-category"
                key={category.id}
                type="button"
                onClick={() => onOpenCategory(category.id)}
              >
                <span className="finance-home-category-icon">{category.icon || '•'}</span>
                <span className="finance-home-category-main">
                  <span className="finance-home-budget-row">
                    <strong>{category.name}</strong>
                    <strong>{formatMinor(category.amountMinor, currency)}</strong>
                  </span>
                  <span className="finance-home-progress">
                    <span style={{ width: `${percent}%` }} />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <FinanceEmptyState
          kind="budget"
          compact
          title={limitsCopy.emptyTitle}
          description={limitsCopy.emptyDescription}
          action={<a href="/categories">{limitsCopy.emptyAction}</a>}
        />
      )}
    </section>
  );
}
