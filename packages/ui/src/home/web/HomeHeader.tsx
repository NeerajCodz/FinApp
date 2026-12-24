import React from 'react';
import { Bell, CalendarDays, Info, ShieldCheck } from 'lucide-react';
import type { HomeAccountOption, HomeOtherCurrencyAccounts } from '../types';
import { CustomSelect, SearchField } from '@finapp/ui/web';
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
  currency,
  currencies,
  onCurrencyChange,
  otherCurrencyAccounts,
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
  currency: string;
  currencies?: readonly string[];
  onCurrencyChange?: (currency: string) => void;
  otherCurrencyAccounts?: readonly HomeOtherCurrencyAccounts[];
  onSearchChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onChooseDate: () => void;
  onOpenSync?: () => void;
  onOpenNotifications?: () => void;
  notificationCount?: number;
}) {
  const showCurrencySwitcher = Boolean(currencies && currencies.length > 1 && onCurrencyChange);
  const showCurrencyNotice = Boolean(
    otherCurrencyAccounts && otherCurrencyAccounts.length > 0 && onCurrencyChange,
  );
  const allAccountsLabel = showCurrencySwitcher
    ? copy.allAccountsInCurrency(currency)
    : copy.allAccounts;

  return (
    <div className="finance-home-header-stack">
      <header className="finance-home-toolbar">
        <div className="finance-home-title">
          <span className="finance-eyebrow">{copy.eyebrow}</span>
          <h1>{copy.title}</h1>
          <p>{copy.subtitle}</p>
        </div>
        <div className="finance-home-controls">
          {showCurrencySwitcher ? (
            <div
              className="finance-home-currency-switch"
              role="group"
              aria-label={copy.currencySwitcherLabel}
            >
              {currencies!.map((code) => {
                const active = code === currency;
                return (
                  <button
                    key={code}
                    type="button"
                    className={active ? 'active' : undefined}
                    aria-pressed={active}
                    onClick={() => onCurrencyChange!(code)}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          ) : null}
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
            <option value="">{allAccountsLabel}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </CustomSelect>
          <SearchField
            className="finance-home-search"
            accessibilityLabel={copy.searchLabel}
            placeholder={copy.searchPlaceholder}
            value={search}
            onChangeText={onSearchChange}
            iconSize={16}
          />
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
      {showCurrencyNotice ? (
        <div className="finance-home-currency-notice" role="status">
          <div className="finance-home-currency-notice-copy">
            <Info size={16} aria-hidden="true" />
            <span>{copy.currencyNotice(currency, otherCurrencyAccounts!)}</span>
          </div>
          <div className="finance-home-currency-notice-actions">
            {otherCurrencyAccounts!.map((group) => (
              <button
                key={group.currency}
                type="button"
                className="finance-home-currency-notice-action"
                onClick={() => onCurrencyChange!(group.currency)}
              >
                {copy.switchToCurrency(group.currency)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
