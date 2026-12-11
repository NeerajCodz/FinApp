'use client';

import { ChartNoAxesCombined, Plus } from 'lucide-react';
import { SearchField, Typography } from '@finapp/ui/web';

export function ActivityHeader({
  query,
  onQueryChange,
  onClearQuery,
  onOpenAnalytics,
  onAddTransaction,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  onClearQuery: () => void;
  onOpenAnalytics: () => void;
  onAddTransaction?: () => void;
}) {
  return (
    <header className="activity-header">
      <div className="activity-heading">
        <Typography variant="title">Activity</Typography>
        <Typography variant="caption">
          Track and manage all your transactions in one place.
        </Typography>
      </div>
      <div className="activity-header-actions">
        <SearchField
          className="activity-search"
          accessibilityLabel="Search transactions"
          onChangeText={onQueryChange}
          onClear={onClearQuery}
          placeholder="Search transactions"
          value={query}
          iconSize={17}
        />
        <button
          className="activity-analytics-icon"
          type="button"
          aria-label={onAddTransaction ? 'Add transaction' : 'Open analytics'}
          onClick={onAddTransaction ?? onOpenAnalytics}
        >
          {onAddTransaction ? (
            <Plus size={25} aria-hidden="true" />
          ) : (
            <ChartNoAxesCombined size={19} aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
