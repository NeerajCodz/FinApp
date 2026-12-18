import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsStatusNotice } from '@finapp/ui/analytics';
import { DateRangePopover } from '@finapp/ui/activity';
import { ThemeProvider } from '@finapp/ui/web';

function renderWithTheme(element: React.ReactElement) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

describe('AnalyticsStatusNotice (web)', () => {
  it('renders nothing in a healthy online state', () => {
    const markup = renderWithTheme(
      React.createElement(AnalyticsStatusNotice, {
        isConnected: true,
        rangeLoading: false,
        groupRangeLoading: false,
        hasCoreError: false,
        hasRangeError: false,
        hasGroupRangeError: false,
        hasAuxiliaryError: false,
        onRetry: () => {},
      }),
    );

    expect(markup).toBe(
      '<div class="finapp-ui-root" data-theme="dark" data-appearance="dark"></div>',
    );
    expect(markup).not.toContain('role="status"');
    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain('Selected server date range loaded.');
    expect(markup).not.toContain('browser-cached');
  });

  it('renders a polite status banner without Retry while loading', () => {
    const markup = renderWithTheme(
      React.createElement(AnalyticsStatusNotice, {
        isConnected: true,
        rangeLoading: true,
        hasCoreError: false,
        hasRangeError: false,
        onRetry: () => {},
      }),
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain('Refreshing transactions…');
    expect(markup).not.toContain('Retry');
  });

  it('renders a plain offline notice without Retry when disconnected', () => {
    const markup = renderWithTheme(
      React.createElement(AnalyticsStatusNotice, {
        isConnected: false,
        rangeLoading: false,
        hasCoreError: false,
        hasRangeError: true,
        onRetry: () => {},
      }),
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain('offline');
    expect(markup).toContain('Showing saved data for this period.');
    expect(markup).not.toContain('Retry');
    expect(markup).not.toContain('browser-cached');
  });

  it('renders role="alert" with plain copy and a Retry button on core or range error', () => {
    const coreMarkup = renderWithTheme(
      React.createElement(AnalyticsStatusNotice, {
        isConnected: true,
        rangeLoading: false,
        hasCoreError: true,
        hasRangeError: false,
        onRetry: () => {},
      }),
    );

    expect(coreMarkup).toContain('role="alert"');
    expect(coreMarkup).toContain('Couldn&#x27;t load analytics right now.');
    expect(coreMarkup).toContain('>Retry<');

    const rangeMarkup = renderWithTheme(
      React.createElement(AnalyticsStatusNotice, {
        isConnected: true,
        rangeLoading: false,
        hasCoreError: false,
        hasRangeError: true,
        onRetry: () => {},
      }),
    );

    expect(rangeMarkup).toContain('role="alert"');
    expect(rangeMarkup).toContain('Showing saved data.');
    expect(rangeMarkup).toContain('>Retry<');
  });
});

describe('DateRangePopover (web) runtime locale', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses undefined runtime locale when formatting calendar dates and month labels', () => {
    const OriginalDateTimeFormat = Intl.DateTimeFormat;
    const seenLocales: unknown[] = [];
    const SpyDateTimeFormat = vi.fn(function (
      this: unknown,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      seenLocales.push(locales);
      return new OriginalDateTimeFormat(locales, options);
    }) as unknown as typeof Intl.DateTimeFormat;
    vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: SpyDateTimeFormat });

    const markup = renderWithTheme(
      React.createElement(DateRangePopover, {
        label: 'Dec 1 – Dec 12',
        startDate: '2026-12-01',
        endDate: '2026-12-12',
        presets: [],
        onPresetSelect: () => {},
        onRangeApply: () => {},
      }),
    );

    expect(markup).toContain('Dec 1 – Dec 12');
    expect(seenLocales.length).toBeGreaterThan(0);
    expect(seenLocales.every((locale) => locale === undefined)).toBe(true);
  });
});
