'use client';

import { useEffect } from 'react';

/**
 * Formats a dynamic page title with the app suffix matching the Next.js root layout template.
 * Returns null when the provided title is empty or whitespace-only.
 */
export function formatDocumentTitle(
  title: string | null | undefined,
  suffix: string,
  separator = '·',
): string | null {
  const trimmed = title?.trim();
  if (!trimmed) return null;
  const cleanSuffix = suffix.trim();
  const cleanSeparator = separator.trim() || '·';
  return cleanSuffix ? `${trimmed} ${cleanSeparator} ${cleanSuffix}` : trimmed;
}

/**
 * Refines `document.title` on client-hydrated detail routes once non-sensitive record names
 * load from IndexedDB or Convex. Restores the SSR fallback title on unmount.
 */
export function useDocumentTitle(
  title: string | null | undefined,
  suffix: string,
  separator = '·',
): void {
  useEffect(() => {
    const formatted = formatDocumentTitle(title, suffix, separator);
    if (!formatted || typeof document === 'undefined') return;
    const previous = document.title;
    document.title = formatted;
    return () => {
      document.title = previous;
    };
  }, [title, suffix, separator]);
}
