'use client';

import React, { type CSSProperties } from 'react';
import { createTokens, type AccentValue, type ThemeMode } from '../../../tokens';
import { GoalRowBalance, GoalRowIdentity } from '../../../finance/web/GoalRowContent';
import goal from '../../../finance/web/Goals.module.css';
import { resolveWidgetTheme } from '../../fontFamily';
import { buildGoalTargetPresentation } from '../targetPresentation';
import styles from './GoalTargetDirectory.module.css';

export type GoalTargetDirectoryProps = Readonly<{
  /** Independently verified current adapter context, not inferred from rows. */
  displayContext: unknown;
  goalsSnapshot: unknown;
  nowMs: number;
  theme: Readonly<{
    mode: ThemeMode;
    accent?: AccentValue;
    fontFamily?: string;
    brandFontFamily?: string;
  }>;
}>;

/** Genuine FinApp read-only goal row identity and amount presentation.
 * No provider access, account/contribution inputs, actions or savings inference. */
export function GoalTargetDirectory({ displayContext, goalsSnapshot, nowMs, theme }: GoalTargetDirectoryProps) {
  const presentation = buildGoalTargetPresentation(displayContext, goalsSnapshot, nowMs);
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
    <section className={styles.widget} aria-label="FinApp goal target metadata"
      aria-busy={presentation.status === 'loading'} style={style}>
      <header className={styles.header}>
        <h2>Goal targets</h2>
        {presentation.scopeLabel && <p>{presentation.scopeLabel}</p>}
      </header>
      <p role="status" className={styles.status}>{presentation.message}</p>
      <p className={styles.status}>Goal metadata and monthly plans only. Saved amounts, progress and account links are unavailable.</p>
      {presentation.rows.length > 0 && (
        <ul className={goal.goalList} role="list">
          {presentation.rows.map(row => (
            <li className={styles.row} key={row.key}>
              <GoalRowIdentity name={row.name} status={row.completionLabel} dateSuffix={row.targetDateSuffix} />
              <GoalRowBalance primary={row.targetLabel} secondary={row.monthlyLabel} />
            </li>
          ))}
        </ul>
      )}
      {presentation.hasMore === true && <p className={styles.status}>More returned goal pages are not loaded in this view.</p>}
    </section>
  );
}
