import React from 'react';
import { Bell, CalendarDays, Search, ShieldCheck } from 'lucide-react';
import type { HomeAccountOption } from '../types';
import { CustomSelect } from '@finapp/ui/web';
import { homeCopy } from '../copy';

const copy = homeCopy.header;

/** Trigger styling that matches the other toolbar controls (same height, radius and type). */
const accountTriggerStyle: React.CSSProperties = {
  minHeight: 40,
  height: 40,
  padding: '0 12px',
  borderRadius: 12,
  border: '1px solid var(--finance-line)',
  background: 'var(--finance-panel)',
  fontSize: '0.8125rem',
  whiteSpace: 'nowrap',
};

export function HomeHeader({
  accounts,
  selectedAccountId,
  search,
  dateLabel,
  onSearchChange,
  onAccountChange,
  onChooseDate,
  onOpenSync,
  onOpenNotifications,
  notificationCount = 0,
}: {
  accounts: readonly HomeAccountOption[];
  selectedAccountId: string;
  search: string;
  dateLabel: string;
  onSearchChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onChooseDate: () => void;
  onOpenSync?: () => void;
  onOpenNotifications?: () => void;
  notificationCount?: number;
}) {
  return (
    <header className="finance-home-toolbar">
      <div className="finance-home-title">
        <span className="finance-eyebrow">{copy.eyebrow}</span>
        <h1>{copy.title}</h1>
        <p>{copy.subtitle}</p>
      </div>
      <div className="finance-home-controls">
        <button className="finance-home-filter" type="button" onClick={onChooseDate}>
          <CalendarDays size={16} aria-hidden="true" />
          <span>{dateLabel}</span>
        </button>
        <CustomSelect
          className="finance-home-account-filter"
          aria-label={copy.accountFilterLabel}
          value={selectedAccountId}
          style={accountTriggerStyle}
          onChange={(event) => onAccountChange(event.currentTarget.value)}
        >
          <option value="">{copy.allAccounts}</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </CustomSelect>
        <label className="finance-home-search">
          <Search size={16} aria-hidden="true" />
          <span className="finance-sr-only">{copy.searchLabel}</span>
          <input
            aria-label={copy.searchLabel}
            placeholder={copy.searchPlaceholder}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>
        <div className="finance-home-status-actions">
          {onOpenNotifications && (
            <button
              className="finance-home-sync"
              type="button"
              aria-label={
                notificationCount > 0
                  ? `Notifications, ${notificationCount} unread`
                  : 'Notifications'
              }
              onClick={onOpenNotifications}
            >
              <Bell size={18} aria-hidden="true" />
              {notificationCount > 0 ? (
                <span className="finance-nav-badge" aria-hidden="true">
                  {notificationCount > 99 ? '99+' : notificationCount}
                </span>
              ) : null}
            </button>
          )}
          {onOpenSync ? (
            <button
              className="finance-home-sync"
              type="button"
              aria-label={copy.syncLabel}
              onClick={onOpenSync}
            >
              <ShieldCheck size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
