'use client';

import React, { type CSSProperties } from 'react';
import { createTokens, type AccentValue, type ThemeMode } from '../../../tokens';
import { GroupExpenseRowContent } from '../../../finance/web/GroupExpenseRowContent';
import { resolveWidgetTheme } from '../../fontFamily';
import { buildGroupExpensePresentation, type GroupExpenseFormatter } from '../expensesPresentation';
import styles from './GroupExpenseDirectory.module.css';

export type GroupExpenseDirectoryProps = Readonly<{
  /** Current independent trusted adapter context. */
  displayContext: unknown;
  expenseSnapshot: unknown;
  /** Optional independently authorized current roster already available to the host. */
  memberSnapshot?: unknown;
  nowMs: number;
  /** Reviewed canonical exact minor-unit formatter, supplied by the caller. */
  formatMinor: GroupExpenseFormatter;
  theme: Readonly<{
    mode: ThemeMode;
    accent?: AccentValue;
    fontFamily?: string;
    brandFontFamily?: string;
  }>;
}>;

/** Real shared FinApp read-only expense row content. No timeline operations,
 * provider state, auth, payment, inferred posting status, totals or action. */
export function GroupExpenseDirectory({
  displayContext, expenseSnapshot, memberSnapshot, nowMs, formatMinor, theme,
}: GroupExpenseDirectoryProps) {
  const presentation = buildGroupExpensePresentation(
    displayContext, expenseSnapshot, memberSnapshot, nowMs, formatMinor,
  );
  const appearance = resolveWidgetTheme(theme);
  const tokens = createTokens(appearance.mode, appearance.accent);
  const style = {
    '--finapp-background': tokens.background,
    '--finapp-foreground': tokens.foreground,
    '--finapp-foreground-muted': tokens.foregroundMuted,
    '--finapp-primary': tokens.primary,
    '--finapp-card': tokens.card,
    '--finapp-border-subtle': tokens.borderSubtle,
    '--finapp-font-sans': appearance.fontFamily,
    '--finapp-font-brand': appearance.brandFontFamily,
    colorScheme: appearance.mode,
  } as CSSProperties;
  return (
    <section className={styles.widget} aria-label="FinApp windowed group expense rows"
      aria-busy={presentation.status === 'loading'} style={style}>
      <header className={styles.header}>
        <h2>Group expense rows</h2>
        {presentation.scopeLabel && <p>{presentation.scopeLabel}</p>}
        {presentation.windowLabel && <p>{presentation.windowLabel}</p>}
        {presentation.asOfLabel && <p>{presentation.asOfLabel}</p>}
      </header>
      <p role="status" className={styles.status}>{presentation.message}</p>
      <p className={styles.status}>Posting status is not returned. No activity or balance totals are shown.</p>
      {presentation.rows.length > 0 && (
        <ul className={styles.rows} role="list">
          {presentation.rows.map(row => (
            <li className={styles.row} key={row.key}>
              <GroupExpenseRowContent title={row.title} secondary={row.secondary}
                amountText={row.amountText ?? 'Reported amount unavailable'} />
            </li>
          ))}
        </ul>
      )}
      {presentation.hasMore === true && (
        <p className={styles.status}>More returned expense pages are not loaded.</p>
      )}
    </section>
  );
}
