'use client';

import React, { type CSSProperties } from 'react';
import { createTokens, type AccentValue, type ThemeMode } from '../../../tokens';
import { RecurringCadenceText, RecurringRowIdentity } from '../../../finance/web/RecurringRowIdentity';
import recurring from '../../../finance/web/RecurringLayout.module.css';
import { resolveWidgetTheme } from '../../fontFamily';
import { buildRecurringDirectoryPresentation } from '../presentation';
import styles from './RecurringScheduleDirectory.module.css';

export type RecurringScheduleDirectoryProps = Readonly<{
  /** Current independent trusted adapter context, never inferred from returned rows. */
  displayContext: unknown;
  snapshot: unknown;
  nowMs: number;
  theme: Readonly<{
    mode: ThemeMode;
    accent?: AccentValue;
    fontFamily?: string;
    brandFontFamily?: string;
  }>;
}>;

/** Read-only ordinary schedule metadata. No Convex, auth, route, timer,
 * generated occurrences, embedded AI widget, or action callback. */
export function RecurringScheduleDirectory({
  displayContext, snapshot, nowMs, theme,
}: RecurringScheduleDirectoryProps) {
  const presentation = buildRecurringDirectoryPresentation(displayContext, snapshot, nowMs);
  const appearance = resolveWidgetTheme(theme);
  const tokens = createTokens(appearance.mode, appearance.accent);
  const style = {
    '--finapp-background': tokens.background,
    '--finapp-foreground': tokens.foreground,
    '--finapp-foreground-muted': tokens.foregroundMuted,
    '--finapp-primary': tokens.primary,
    '--finapp-card': tokens.card,
    '--finapp-border-subtle': tokens.borderSubtle,
    '--finance-line': tokens.borderSubtle,
    '--finapp-font-sans': appearance.fontFamily,
    '--finapp-font-brand': appearance.brandFontFamily,
    colorScheme: appearance.mode,
  } as CSSProperties;

  return (
    <section
      className={`${recurring.page} ${styles.widget}`}
      aria-label="FinApp recurring schedule metadata"
      aria-busy={presentation.status === 'loading'}
      style={style}
    >
      <header className={styles.header}>
        <h2>Recurring schedule metadata</h2>
        {presentation.scopeLabel && <p>{presentation.scopeLabel}</p>}
        {presentation.asOfLabel && <p>{presentation.asOfLabel}</p>}
      </header>
      <p role="status" className={styles.status}>{presentation.message}</p>
      <p className={styles.status}>
        Lifecycle status is not returned. Dates and flags are reported metadata, not evidence of a charge or posting.
      </p>
      {presentation.rows.length > 0 && (
        <ul className={recurring.ledger} role="list">
          {presentation.rows.map((row) => (
            <li className={recurring.rule} key={row.key}>
              <div className={recurring.readOnlyRow}>
                <RecurringRowIdentity title={row.name}>
                  <small>{row.nextLabel}</small>
                  <small>{row.endLabel}</small>
                </RecurringRowIdentity>
              </div>
              <div className={`${recurring.ruleFooter} ${styles.metadata}`}>
                <RecurringCadenceText>{row.cadence}</RecurringCadenceText>
                <RecurringCadenceText>{row.enabledLabel}</RecurringCadenceText>
                <RecurringCadenceText>{row.autoCreateLabel}</RecurringCadenceText>
              </div>
            </li>
          ))}
        </ul>
      )}
      {presentation.hasMore === true && (
        <p className={styles.status}>More returned pages are not loaded in this view.</p>
      )}
    </section>
  );
}
