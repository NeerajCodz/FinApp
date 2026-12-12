'use client';

import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { Plus } from 'lucide-react';
import { FinanceBrand } from './FinanceBrand';
import styles from './FinanceWorkspace.module.css';

export type ChromeRegion = 'top' | 'bottom';

export type ChromeElementMeasurement = {
  region: ChromeRegion;
  rect: { top: number; bottom: number; width: number; height: number };
};

export const CHROME_SCROLL_SAFETY_MARGIN_PX = 16;
export const CHROME_TOP_SELECTOR = '[data-chrome-region="top"], .finance-topbar';
export const CHROME_BOTTOM_SELECTOR = '[data-chrome-region="bottom"], .finance-desktop-add';

/**
 * Computes root `scroll-padding-top` and `scroll-padding-bottom` offsets (in px) from
 * visible fixed/sticky top and bottom chrome bounding rects plus a safety margin.
 */
export function computeChromeScrollOffsets(
  measurements: readonly ChromeElementMeasurement[],
  viewportHeight: number,
  safetyMargin: number = CHROME_SCROLL_SAFETY_MARGIN_PX,
): { top: number; bottom: number } {
  const safeViewportHeight = Math.max(0, viewportHeight);
  const midpoint = safeViewportHeight / 2;
  let obscuredTop = 0;
  let obscuredBottom = 0;

  for (const { region, rect } of measurements) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (region === 'top' && rect.top < midpoint) {
      obscuredTop = Math.max(obscuredTop, Math.ceil(Math.max(0, rect.bottom)));
    } else if (region === 'bottom' && rect.bottom > midpoint) {
      obscuredBottom = Math.max(
        obscuredBottom,
        Math.ceil(Math.max(0, safeViewportHeight - rect.top)),
      );
    }
  }

  return {
    top: obscuredTop > 0 ? obscuredTop + safetyMargin : safetyMargin,
    bottom: obscuredBottom > 0 ? obscuredBottom + safetyMargin : safetyMargin,
  };
}

/**
 * Observes fixed/sticky top and bottom chrome elements (`data-chrome-region="top"` / `"bottom"`,
 * `.finance-topbar`, `.finance-desktop-add`) with `ResizeObserver` and `MutationObserver`,
 * updating `--finapp-chrome-top-offset` and `--finapp-chrome-bottom-offset` on
 * `document.documentElement` inside `requestAnimationFrame`.
 */
export function useChromeScrollPadding(safetyMargin: number = CHROME_SCROLL_SAFETY_MARGIN_PX) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const root = document.documentElement;
    const observed = new Set<Element>();
    let rafId: number | null = null;
    let lastTop = '';
    let lastBottom = '';

    const collectElements = () => {
      const topEls = Array.from(document.querySelectorAll(CHROME_TOP_SELECTOR));
      const bottomEls = Array.from(document.querySelectorAll(CHROME_BOTTOM_SELECTOR));
      return { topEls, bottomEls };
    };

    const measure = () => {
      rafId = null;
      const { topEls, bottomEls } = collectElements();
      const measurements: ChromeElementMeasurement[] = [];

      for (const el of topEls) {
        const rect = el.getBoundingClientRect();
        measurements.push({ region: 'top', rect });
      }
      for (const el of bottomEls) {
        const rect = el.getBoundingClientRect();
        measurements.push({ region: 'bottom', rect });
      }

      const { top, bottom } = computeChromeScrollOffsets(
        measurements,
        window.innerHeight,
        safetyMargin,
      );
      const nextTop = `${top}px`;
      const nextBottom = `${bottom}px`;

      if (nextTop !== lastTop) {
        root.style.setProperty('--finapp-chrome-top-offset', nextTop);
        lastTop = nextTop;
      }
      if (nextBottom !== lastBottom) {
        root.style.setProperty('--finapp-chrome-bottom-offset', nextBottom);
        lastBottom = nextBottom;
      }
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null;

    const syncObserved = () => {
      if (!resizeObserver) return;
      const { topEls, bottomEls } = collectElements();
      const current = new Set<Element>([...topEls, ...bottomEls]);

      for (const el of observed) {
        if (!current.has(el)) {
          resizeObserver.unobserve(el);
          observed.delete(el);
        }
      }
      for (const el of current) {
        if (!observed.has(el)) {
          resizeObserver.observe(el);
          observed.add(el);
        }
      }
    };

    syncObserved();
    scheduleMeasure();

    const mutationObserver =
      typeof MutationObserver !== 'undefined' && document.body
        ? new MutationObserver(() => {
            syncObserved();
            scheduleMeasure();
          })
        : null;

    if (mutationObserver && document.body) {
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-chrome-region', 'class', 'style'],
      });
    }

    window.addEventListener('resize', scheduleMeasure, { passive: true });

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      root.style.removeProperty('--finapp-chrome-top-offset');
      root.style.removeProperty('--finapp-chrome-bottom-offset');
    };
  }, [safetyMargin]);
}

export function FinanceWorkspace({
  children,
  navigation,
  brandLink,
  mobileNavigation,
  mobileHeaderAction,
  brandAction,
  onAdd,
}: {
  children: ReactNode;
  navigation: ReactNode;
  brandLink?: ReactNode;
  mobileNavigation?: ReactNode;
  /** Top-right of the phone header (e.g. the profile avatar). */
  mobileHeaderAction?: ReactNode;
  /** Next to the brand in the desktop sidebar (e.g. sync and notifications). */
  brandAction?: ReactNode;
  onAdd?: () => void;
}) {
  return (
    <div className={styles.workspace}>
      <aside className={styles.sidebar} aria-label="Finapp">
        <div className={styles.brand}>
          {brandLink ?? <FinanceBrand />}
          {brandAction ? <span className={styles.brandAction}>{brandAction}</span> : null}
        </div>
        <p className={styles.navigationLabel}>YOUR MONEY</p>
        <nav className={styles.navigation} aria-label="Main navigation">
          {navigation}
        </nav>
      </aside>
      <div className={styles.main}>
        <header className={styles.mobileHeader}>
          {brandLink ?? <FinanceBrand />}
          {mobileHeaderAction ? (
            <span className={styles.mobileHeaderAction}>{mobileHeaderAction}</span>
          ) : null}
        </header>
        <div className={styles.content}>{children}</div>
        {mobileNavigation}
      </div>
      {onAdd ? (
        <button
          type="button"
          className={styles.add}
          data-chrome-region="bottom"
          aria-label="Add"
          onClick={onAdd}
        >
          <Plus size={28} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
