import React from 'react';
import { CalendarClock } from 'lucide-react';
import { formatMinor } from '@convex/shared/money';
import { FinanceEmptyState } from '../../finance/web/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const billsCopy = homeCopy.bills;

export function HomeRecurring({
  data,
  currency,
  onSeeAllBills,
}: {
  data: HomeDashboardData;
  currency: string;
  onSeeAllBills: () => void;
}) {
  return (
    <section className="finance-home-panel">
      <div className="finance-home-section-heading">
        <div>
          <span className="finance-eyebrow">{billsCopy.eyebrow}</span>
          <h2>{billsCopy.title}</h2>
        </div>
        <button type="button" onClick={onSeeAllBills}>
          {billsCopy.action}
        </button>
      </div>
      {data.upcomingBills.length ? (
        <div className="finance-home-bill-list">
          {data.upcomingBills.map((bill) => (
            <div className="finance-home-bill" key={bill.id}>
              <span className="finance-home-bill-icon">
                <CalendarClock size={17} aria-hidden="true" />
              </span>
              <span>
                <strong>{bill.name}</strong>
                <small>
                  {new Date(bill.nextOccurrence).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </small>
              </span>
              <strong>{formatMinor(bill.amountMinor, bill.currency || currency)}</strong>
            </div>
          ))}
        </div>
      ) : (
        <FinanceEmptyState
          kind="recurring"
          compact
          title={billsCopy.emptyTitle}
          description={billsCopy.emptyDescription}
          action={<a href="/recurring">{billsCopy.emptyAction}</a>}
        />
      )}
    </section>
  );
}
