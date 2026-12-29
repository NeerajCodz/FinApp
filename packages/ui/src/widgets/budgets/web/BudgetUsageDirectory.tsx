'use client';

import React, { type CSSProperties } from 'react';
import { createTokens, type AccentValue, type ThemeMode } from '../../../tokens';
import { MeterView } from '../../../charts/web/MeterView';
import { resolveWidgetTheme } from '../../fontFamily';
import { buildBudgetDirectoryPresentation, type BudgetDirectoryFormatter } from '../presentation';
import styles from './BudgetUsageDirectory.module.css';

export type BudgetUsageDirectoryProps = Readonly<{
  displayContext: unknown;
  budgetSnapshot: unknown;
  nowMs: number;
  /** Reviewed canonical exact minor-unit formatter, supplied by the caller. */
  formatMinor: BudgetDirectoryFormatter;
  theme: Readonly<{
    mode: ThemeMode;
    accent?: AccentValue;
    fontFamily?: string;
    brandFontFamily?: string;
  }>;
}>;

/** Controlled normal read-only budget usage. The internal existing chart
 * visual receives bounded basis points only, never Number-converted money. */
export function BudgetUsageDirectory({
  displayContext, budgetSnapshot, nowMs, formatMinor, theme,
}: BudgetUsageDirectoryProps) {
  const presentation = buildBudgetDirectoryPresentation(displayContext, budgetSnapshot, nowMs, formatMinor);
  const appearance = resolveWidgetTheme(theme);
  const tokens = createTokens(appearance.mode, appearance.accent);
  const style = {
    '--finapp-background': tokens.background,
    '--finapp-foreground': tokens.foreground,
    '--finapp-foreground-muted': tokens.foregroundMuted,
    '--finapp-card': tokens.card,
    '--finapp-border-subtle': tokens.borderSubtle,
    '--finapp-income': tokens.income,
    '--finapp-warning': tokens.warning,
    '--finapp-expense': tokens.expense,
    '--finapp-font-sans': appearance.fontFamily,
    '--finapp-font-brand': appearance.brandFontFamily,
    colorScheme: appearance.mode,
  } as CSSProperties;
  return (
    <section className={styles.widget} aria-label="FinApp monthly budget usage"
      aria-busy={presentation.status === 'loading'} style={style}>
      <header className={styles.header}>
        <h2>Monthly budget usage</h2>
        {presentation.scopeLabel && <p>{presentation.scopeLabel}</p>}
      </header>
      <p role="status" className={styles.status}>{presentation.message}</p>
      {presentation.rows.length > 0 && (
        <ul className={styles.rows} role="list">
          {presentation.rows.map((row) => (
            <li className={styles.row} key={row.key}>
              <div className={styles.identity}>
                {row.icon && <span aria-hidden="true">{row.icon}</span>}
                <strong>{row.name}</strong>
              </div>
              <p className={styles.status}>{row.currencyLabel} · {row.monthLabel}</p>
              {row.amounts === null ? (
                <p className={styles.status}>Amounts and usage unavailable.</p>
              ) : (
                <>
                  <dl className={styles.amounts}>
                    <div><dt>Limit</dt><dd>{row.amounts.limitText}</dd></div>
                    <div><dt>Net spent</dt><dd>{row.amounts.spentText}</dd></div>
                    <div><dt>Remaining</dt><dd>{row.amounts.remainingText}</dd></div>
                  </dl>
                  <p className={styles.status}>{row.amounts.usageLabel} · {row.amounts.statusLabel}</p>
                  <MeterView value={row.amounts.meterBasisPoints} max={10000} decorative thin model={{
                    widthPercent: `${row.amounts.meterBasisPoints / 100}%`,
                    color: tokens[row.amounts.meterTone],
                  }} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {presentation.hasMore && <p className={styles.status}>More returned budget pages are not loaded.</p>}
    </section>
  );
}
