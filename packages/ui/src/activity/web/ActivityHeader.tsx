'use client';

import React from 'react';
import { ChartNoAxesCombined, Plus } from 'lucide-react';
import { PageHeader, SearchField, Typography } from '@finapp/ui/web';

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
    <PageHeader
      className="activity-header"
      headingClassName="activity-heading"
      actionsClassName="activity-header-actions"
      title="Activity"
      subtitle={
        <Typography variant="caption">
          Track and manage all your transactions in one place.
        </Typography>
      }
      actions={
        <>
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
        </>
      }
    />
  );
}
