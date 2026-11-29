import React from 'react';
import { ArrowUpRight, CalendarClock, UsersRound } from 'lucide-react';
import { formatMinor } from '@convex/shared/money';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';
import { FinanceEmptyState } from '../../finance/web/FinanceEmptyState';

const groupsCopy = homeCopy.groups;
const billsCopy = homeCopy.bills;

export function HomeGroupsBills({
  data,
  currency,
  onOpenGroup,
  onSeeAllGroups,
  onSeeAllBills,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenGroup: (id: string) => void;
  onSeeAllGroups: () => void;
  onSeeAllBills: () => void;
}) {
  return (
    <div className="finance-home-pair finance-home-groups-pair">
      <section className="finance-home-panel">
        <div className="finance-home-section-heading">
          <div>
            <span className="finance-eyebrow">{groupsCopy.eyebrow}</span>
            <h2>{groupsCopy.title}</h2>
          </div>
          <button type="button" onClick={onSeeAllGroups}>
            {groupsCopy.action}
          </button>
        </div>
        {data.groups.length ? (
          <div className="finance-home-group-list">
            {data.groups.map((group) => (
              <button
                className="finance-home-group"
                key={group.id}
                type="button"
                onClick={() => onOpenGroup(group.id)}
              >
                <span className="finance-home-group-icon">
                  <UsersRound size={17} aria-hidden="true" />
                </span>
                <span className="finance-home-group-main">
                  <strong>{group.name}</strong>
                  <small>
                    {groupsCopy.members(group.memberCount)} ·{' '}
                    {groupsCopy.spent(formatMinor(group.spentMinor, group.currency || currency))}
                  </small>
                </span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : (
          <FinanceEmptyState
            kind="group"
            compact
            title={groupsCopy.emptyTitle}
            description={groupsCopy.emptyDescription}
            action={<a href="/groups">{groupsCopy.emptyAction}</a>}
          />
        )}
      </section>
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
    </div>
  );
}
