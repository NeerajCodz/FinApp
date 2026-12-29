'use client';

import React, { type CSSProperties } from 'react';
import { createTokens, type AccentValue, type ThemeMode } from '../../../tokens';
import { CategoryIconView } from '../../../finance/web/CategoryIconView';
import { MoneyDisplay } from '../../../finance/web/MoneyDisplay';
import {
  TransactionRowView,
  transactionAmountColor,
} from '../../../finance/web/TransactionRowView';
import {
  buildTransactionWidgetModel,
  type TransactionWidgetSnapshot,
  type TransactionWidgetDisplayContext,
  type TransactionWidgetFormatter,
} from '../model';
import { resolveWidgetTheme } from '../../fontFamily';
import styles from './TransactionListWidget.module.css';

export type TransactionListWidgetProps = {
  snapshot: TransactionWidgetSnapshot;
  /** Independently owned current selection/request. Never infer from a received snapshot. */
  displayContext: TransactionWidgetDisplayContext | null;
  formatMinor: TransactionWidgetFormatter;
  theme: Readonly<{
    mode: ThemeMode;
    accent?: AccentValue;
    fontFamily?: string;
    brandFontFamily?: string;
  }>;
  onOpenTransaction?: (id: string) => void;
  onLoadMore?: () => void;
  onRefresh?: () => void;
  onReconnect?: () => void;
};

/** A normal controlled React widget, not an MCP App, AI tool result, or data client. */
export function TransactionListWidget({
  snapshot,
  displayContext,
  formatMinor,
  theme,
  onOpenTransaction,
  onLoadMore,
  onRefresh,
  onReconnect,
}: TransactionListWidgetProps) {
  const model = buildTransactionWidgetModel(snapshot, displayContext, formatMinor);
  const appearance = resolveWidgetTheme(theme);
  const tokens = createTokens(appearance.mode, appearance.accent);
  const style = {
    '--finapp-background': tokens.background,
    '--finapp-foreground': tokens.foreground,
    '--finapp-foreground-muted': tokens.foregroundMuted,
    '--finapp-card': tokens.card,
    '--finapp-border': tokens.border,
    '--finapp-border-control': tokens.borderControl,
    '--finapp-surface-raised': tokens.surfaceRaised,
    '--finapp-primary': tokens.primary,
    '--finapp-primary-foreground': tokens.primaryForeground,
    '--finapp-accent': tokens.accent,
    '--finapp-accent-foreground': tokens.accentForeground,
    '--finapp-font-sans': appearance.fontFamily,
    '--finapp-font-brand': appearance.brandFontFamily,
    colorScheme: appearance.mode,
  } as CSSProperties;
  const connected = model.connection === 'connected';
  const hasHeaderAction = connected ? Boolean(onRefresh) : Boolean(onReconnect);
  return (
    <section
      className={styles.widget}
      aria-label="FinApp transactions"
      aria-busy={model.loading}
      style={style}
    >
      <header className={styles.header}>
        <div className={styles.context}>
          <h2>Transactions</h2>
          <p>Your latest FinApp activity</p>
          {model.scope ? (
            <>
              <p>
                {model.scope.kind === 'selected-account' ? 'Selected account' : 'All accounts'}
                {' · '}
                {model.scope.accountLabel}
              </p>
              <p>
                {model.scope.periodLabel}
                {' · '}
                {model.scope.currency.kind === 'single'
                  ? model.scope.currency.code
                  : 'Multiple currencies'}
              </p>
            </>
          ) : null}
        </div>
        {connected && onRefresh ? (
          <button
            type="button"
            className={model.loading ? undefined : styles.primaryAction}
            onClick={onRefresh}
            disabled={model.loading}
          >
            Refresh
          </button>
        ) : !connected && onReconnect ? (
          <button type="button" className={styles.primaryAction} onClick={onReconnect}>
            Connect FinApp
          </button>
        ) : null}
      </header>
      <div className={styles.status} role="status">
        <p>{model.statusMessage}</p>
        {model.freshnessMessage ? <p>{model.freshnessMessage}</p> : null}
      </div>
      {model.rows.length ? (
        <ul className={styles.rows} aria-label="Transactions shown">
          {model.rows.map((row) => (
            <li key={row.id} className={styles.row}>
              <TransactionRowView
                title={row.title}
                date={row.dateLabel}
                layout="widget"
                mutedColor={tokens.foregroundMuted}
                metadata={row.metadata}
                supplementaryDetails={row.metadata}
                categoryControl={
                  <CategoryIconView
                    label={row.categoryLabel}
                    icon={row.categoryIcon}
                    tokens={tokens}
                  />
                }
                amount={
                  <MoneyDisplay
                    formatted={row.amount}
                    color={transactionAmountColor(row.amountAvailable ? row.type : null, tokens)}
                  />
                }
                onPress={onOpenTransaction ? () => onOpenTransaction(row.id) : undefined}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {model.hasMore ? (
        <footer className={styles.more}>
          <p>More transactions may be available.</p>
          {onLoadMore ? (
            <button
            type="button"
            className={hasHeaderAction ? undefined : styles.primaryAction}
            onClick={onLoadMore}
          >
              Load more
            </button>
          ) : null}
        </footer>
      ) : null}
    </section>
  );
}
