import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { formatMinor } from '@convex/shared/money';
import { CashFlowChart } from '../../analytics/web/CashFlowChart';
import { Meter } from '../../charts/web';
import { FinanceEmptyState } from '../../finance/web/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const flowCopy = homeCopy.cashFlow;
const limitsCopy = homeCopy.categoryLimits;

/** Cash flow beside "Category limits": the categories closest to their monthly limit. */
export function HomeFlowLimits({
  data,
  currency,
  onOpenAnalytics,
  onOpenCategory,
  onSeeAllCategories,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenAnalytics?: () => void;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
}) {
  return (
    <div className="finance-home-pair finance-home-flow-pair">
      <section className="finance-home-panel finance-home-flow-panel">
        <div className="finance-home-section-heading">
          <div>
            <span className="finance-eyebrow">{flowCopy.eyebrow}</span>
            <h2>{flowCopy.title}</h2>
          </div>
          {onOpenAnalytics ? (
            <button type="button" onClick={onOpenAnalytics}>
              {flowCopy.action} <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <a href="/analytics">
              {flowCopy.action} <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}
        </div>
        <CashFlowChart buckets={data.cashFlow} currency={currency} />
      </section>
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
    </div>
  );
}
