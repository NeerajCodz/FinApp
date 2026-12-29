'use client';

import React, { type CSSProperties } from 'react';
import { createTokens, type AccentValue, type ThemeMode } from '../../../tokens';
import { CategoryIconView } from '../../../finance/web/CategoryIconView';
import { CategoryRowIdentity } from '../../../finance/web/CategoryRowIdentity';
import category from '../../../finance/web/CategoriesOverview.module.css';
import { resolveWidgetTheme } from '../../fontFamily';
import { buildCategoryDirectoryPresentation } from '../presentation';
import styles from './CategoryDirectory.module.css';

export type CategoryDirectoryProps = Readonly<{
  /** Current independently verified adapter context, not returned row inference. */
  displayContext: unknown;
  categorySnapshot: unknown;
  nowMs: number;
  theme: Readonly<{
    mode: ThemeMode;
    accent?: AccentValue;
    fontFamily?: string;
    brandFontFamily?: string;
  }>;
}>;

/** Read-only identity metadata. No budget input, activity estimates,
 * provider authentication, data loading, action callback or AI runtime. */
export function CategoryDirectory({ displayContext, categorySnapshot, nowMs, theme }: CategoryDirectoryProps) {
  const presentation = buildCategoryDirectoryPresentation(displayContext, categorySnapshot, nowMs);
  const appearance = resolveWidgetTheme(theme);
  const tokens = createTokens(appearance.mode, appearance.accent);
  const style = {
    '--finapp-background': tokens.background,
    '--finapp-foreground': tokens.foreground,
    '--finapp-foreground-muted': tokens.foregroundMuted,
    '--finapp-card': tokens.card,
    '--finapp-primary': tokens.primary,
    '--finapp-border-subtle': tokens.borderSubtle,
    '--finapp-surface-raised': tokens.surfaceRaised,
    '--finapp-font-sans': appearance.fontFamily,
    '--finapp-font-brand': appearance.brandFontFamily,
    colorScheme: appearance.mode,
  } as CSSProperties;
  return (
    <section className={`${category.page} ${styles.widget}`}
      aria-label="FinApp category metadata" aria-busy={presentation.status === 'loading'} style={style}>
      <header className={styles.header}>
        <h2>Category directory</h2>
        {presentation.scopeLabel && <p>{presentation.scopeLabel}</p>}
      </header>
      <p role="status" className={styles.status}>{presentation.message}</p>
      <p className={styles.status}>
        Identity metadata only. Activity and amounts are not part of this directory.
      </p>
      {presentation.rows.length > 0 && (
        <ul className={category.rows} role="list">
          {presentation.rows.map((row) => (
            <li key={row.key} className={styles.row}>
              <CategoryRowIdentity
                name={row.name}
                icon={<CategoryIconView label={row.name} icon={row.icon ?? undefined} tokens={tokens} />}
              >
                <small>{row.valuationCurrencyLabel}</small>
              </CategoryRowIdentity>
            </li>
          ))}
        </ul>
      )}
      {presentation.hasMore && <p className={styles.status}>More returned pages are not loaded in this view.</p>}
    </section>
  );
}
