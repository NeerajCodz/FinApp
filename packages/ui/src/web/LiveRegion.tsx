'use client';

import React from 'react';

export type LiveRegionPoliteness = 'polite' | 'assertive';

export type LiveRegionElement = 'div' | 'span' | 'p';

export type LiveRegionProps = Omit<React.HTMLAttributes<HTMLElement>, 'role'> & {
  /** Politeness level: 'polite' uses role="status", 'assertive' uses role="alert". */
  politeness?: LiveRegionPoliteness;
  /** Whether assistive technologies should announce the entire region on updates. */
  atomic?: boolean;
  /** Hide visually with `.finapp-sr-only` while remaining available to screen readers. */
  visuallyHidden?: boolean;
  /** Optional delay in milliseconds before updating announced content (useful for search/filter). */
  debounceMs?: number;
  /** Underlying HTML element to render. */
  as?: LiveRegionElement;
  /** Optional text message to announce (falls back to `children`). */
  message?: string;
  children?: React.ReactNode;
};

/**
 * Accessible ARIA live region container that always mounts in the DOM before dynamic text arrives,
 * ensuring screen readers register the region prior to status or error updates.
 */
export function LiveRegion({
  politeness = 'polite',
  atomic = true,
  visuallyHidden = false,
  debounceMs = 0,
  as = 'div',
  message,
  children,
  className,
  ...props
}: LiveRegionProps) {
  const content = message !== undefined ? message : children;
  const [debouncedContent, setDebouncedContent] = React.useState<React.ReactNode>(content);

  React.useEffect(() => {
    if (debounceMs <= 0) {
      setDebouncedContent(content);
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedContent(content);
    }, debounceMs);
    return () => {
      clearTimeout(timer);
    };
  }, [content, debounceMs]);

  const renderedContent = debounceMs > 0 ? debouncedContent : content;
  const role = politeness === 'assertive' ? 'alert' : 'status';
  const mergedClassName = [visuallyHidden ? 'finapp-sr-only' : undefined, className]
    .filter(Boolean)
    .join(' ');

  return React.createElement(
    as,
    {
      ...props,
      role,
      'aria-live': politeness,
      'aria-atomic': atomic ? 'true' : 'false',
      className: mergedClassName || undefined,
    },
    renderedContent,
  );
}
