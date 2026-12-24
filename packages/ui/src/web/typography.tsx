'use client';

import React from 'react';
import type { ThemeMode } from '../tokens';

export type Appearance = ThemeMode | 'system';

export function getTouchTargetStyle(style: React.CSSProperties = {}): React.CSSProperties {
  return { minWidth: 44, minHeight: 44, ...style };
}

type TextProps = React.HTMLAttributes<HTMLElement> & {
  as?: React.ElementType;
  accessibilityLabel?: string;
  accessibilityRole?: React.AriaRole;
  accessibilityHint?: string;
};

export function Text({
  as: Component = 'span',
  className,
  accessibilityLabel,
  accessibilityRole,
  accessibilityHint,
  ...props
}: TextProps) {
  return (
    <Component
      className={['finapp-text', className].filter(Boolean).join(' ')}
      role={accessibilityRole}
      aria-label={accessibilityLabel}
      aria-description={accessibilityHint}
      {...props}
    />
  );
}

export type TypographyVariant =
  | 'hero'
  | 'display'
  | 'title'
  | 'heading'
  | 'metric'
  | 'bodyLarge'
  | 'body'
  | 'small'
  | 'caption'
  | 'label';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type HeadingVariant = 'hero' | 'display' | 'title' | 'heading';

type TypographyProps = TextProps & { variant?: TypographyVariant };
const typographyTags: Record<TypographyVariant, React.ElementType> = {
  hero: 'h1',
  display: 'h1',
  title: 'h2',
  heading: 'h3',
  metric: 'p',
  bodyLarge: 'p',
  body: 'p',
  small: 'small',
  caption: 'small',
  label: 'span',
};

/**
 * Renders styled text using the FinApp type scale.
 *
 * For semantic document headings, prefer {@link Heading} (with an explicit `level`)
 * or {@link PageHeader} (for page-level `<h1>` titles) so visual styling is decoupled
 * from HTML heading levels. For numeric KPI values, use `variant="metric"` (renders `<p>`).
 */
export function Typography({
  variant = 'body',
  as,
  className,
  accessibilityLabel,
  accessibilityRole,
  accessibilityHint,
  ...props
}: TypographyProps) {
  const Component = as ?? typographyTags[variant];
  return (
    <Component
      className={['finapp-typography', `finapp-typography--${variant}`, className]
        .filter(Boolean)
        .join(' ')}
      role={accessibilityRole}
      aria-label={accessibilityLabel}
      aria-description={accessibilityHint}
      {...props}
    />
  );
}

export type HeadingProps = React.HTMLAttributes<HTMLHeadingElement> & {
  level: HeadingLevel;
  variant?: HeadingVariant;
  accessibilityLabel?: string;
  accessibilityRole?: React.AriaRole;
  accessibilityHint?: string;
};

const headingTags: Record<HeadingLevel, 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'> = {
  1: 'h1',
  2: 'h2',
  3: 'h3',
  4: 'h4',
  5: 'h5',
  6: 'h6',
};

/**
 * Semantic heading primitive that decouples the HTML heading level (`h1`–`h6`)
 * from visual typography styling (`hero`, `display`, `title`, or `heading`).
 */
export function Heading({
  level,
  variant = 'heading',
  className,
  accessibilityLabel,
  accessibilityRole,
  accessibilityHint,
  ...props
}: HeadingProps) {
  const Component = headingTags[level];
  return (
    <Component
      className={['finapp-typography', `finapp-typography--${variant}`, className]
        .filter(Boolean)
        .join(' ')}
      role={accessibilityRole}
      aria-label={accessibilityLabel}
      aria-description={accessibilityHint}
      {...props}
    />
  );
}
