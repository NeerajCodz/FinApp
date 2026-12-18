import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveAnalyticsStatusNotice } from '../../packages/ui/src/analytics/statusNotice';
import { formatCalendarDate } from '../../packages/ui/src/activity/dateRangeCalendar';
import { formatTransactionDate } from '../../packages/ui/src/finance/datetime';

const repoRoot = resolve(process.cwd(), '../..');

describe('resolveAnalyticsStatusNotice', () => {
  it('returns null when Analytics is healthy and online', () => {
    expect(
      resolveAnalyticsStatusNotice({
        isConnected: true,
        rangeLoading: false,
        groupRangeLoading: false,
        hasCoreError: false,
        hasRangeError: false,
        hasGroupRangeError: false,
        hasAuxiliaryError: false,
      }),
    ).toBeNull();
  });

  it('returns a plain loading status notice while refreshing transactions or shared activity', () => {
    expect(
      resolveAnalyticsStatusNotice({
        isConnected: true,
        rangeLoading: true,
        groupRangeLoading: false,
        hasCoreError: false,
        hasRangeError: false,
      }),
    ).toEqual({
      kind: 'loading',
      role: 'status',
      message: 'Refreshing transactions…',
      showRetry: false,
      isDestructive: false,
    });

    expect(
      resolveAnalyticsStatusNotice({
        isConnected: true,
        rangeLoading: false,
        groupRangeLoading: true,
        hasCoreError: false,
        hasRangeError: false,
      }),
    ).toEqual({
      kind: 'loading',
      role: 'status',
      message: 'Refreshing shared activity…',
      showRetry: false,
      isDestructive: false,
    });
  });

  it('returns a plain offline status notice when disconnected without a core error', () => {
    expect(
      resolveAnalyticsStatusNotice({
        isConnected: false,
        rangeLoading: false,
        hasCoreError: false,
        hasRangeError: true,
      }),
    ).toEqual({
      kind: 'offline',
      role: 'status',
      message: "You're offline. Showing saved data for this period.",
      showRetry: false,
      isDestructive: false,
    });
  });

  it('returns an alert with Retry for partial range or auxiliary errors while online', () => {
    expect(
      resolveAnalyticsStatusNotice({
        isConnected: true,
        rangeLoading: false,
        hasCoreError: false,
        hasRangeError: true,
      }),
    ).toEqual({
      kind: 'error',
      role: 'alert',
      message: "Some data for this period couldn't be loaded. Showing saved data.",
      showRetry: true,
      isDestructive: true,
    });

    expect(
      resolveAnalyticsStatusNotice({
        isConnected: true,
        rangeLoading: false,
        hasCoreError: false,
        hasRangeError: false,
        hasGroupRangeError: true,
      }),
    ).toMatchObject({
      kind: 'error',
      role: 'alert',
      showRetry: true,
    });

    expect(
      resolveAnalyticsStatusNotice({
        isConnected: true,
        rangeLoading: false,
        hasCoreError: false,
        hasRangeError: false,
        hasAuxiliaryError: true,
      }),
    ).toMatchObject({
      kind: 'error',
      role: 'alert',
      showRetry: true,
    });
  });

  it('returns a plain core error alert with Retry even while offline', () => {
    expect(
      resolveAnalyticsStatusNotice({
        isConnected: false,
        rangeLoading: false,
        hasCoreError: true,
        hasRangeError: false,
      }),
    ).toEqual({
      kind: 'error',
      role: 'alert',
      message: "Couldn't load analytics right now.",
      showRetry: true,
      isDestructive: true,
    });
  });
});

describe('runtime device locale date helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes undefined locale to Intl.DateTimeFormat in formatTransactionDate', () => {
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

    const timestamp = Date.UTC(2026, 11, 12, 15, 30);
    const formatted = formatTransactionDate(timestamp, false, 'UTC');

    expect(seenLocales).toEqual([undefined]);
    expect(formatted).toBe(
      new OriginalDateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        timestamp,
      ),
    );
  });

  it('passes undefined locale to Intl.DateTimeFormat in formatCalendarDate', () => {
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

    const formatted = formatCalendarDate('2026-12-12');

    expect(seenLocales).toEqual([undefined]);
    expect(formatted).toBe(
      new OriginalDateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(2026, 11, 12))),
    );
  });

  it('removes hardcoded en-US and en-GB date locales from shared helpers, Lists, Activity, and Analytics', () => {
    const updatedFiles = [
      'packages/ui/src/finance/datetime.ts',
      'packages/ui/src/activity/dateRangeCalendar.ts',
      'packages/ui/src/activity/web/DateRangePopover.tsx',
      'packages/ui/src/activity/native/DateRangePopover.tsx',
      'apps/web/components/finance/lists/SharedListScreen.tsx',
      'apps/mobile/components/lists/ListCollaborationScreens.tsx',
      'apps/web/app/(finance)/activity/screen.tsx',
      'apps/mobile/app/(tabs)/activity.tsx',
      'apps/web/app/(finance)/analytics/screen.tsx',
      'apps/mobile/app/analytics/index.tsx',
    ];

    for (const relPath of updatedFiles) {
      const content = readFileSync(join(repoRoot, relPath), 'utf8');
      expect(content, relPath).not.toMatch(/['"]en-(?:US|GB)['"]/);
    }

    // Routine sync jargon must stay out of web and mobile Analytics screens.
    for (const relPath of [
      'apps/web/app/(finance)/analytics/screen.tsx',
      'apps/mobile/app/analytics/index.tsx',
    ]) {
      const content = readFileSync(join(repoRoot, relPath), 'utf8');
      expect(content, relPath).not.toContain('Selected server date range loaded.');
      expect(content, relPath).not.toContain('Showing browser-cached transactions');
      expect(content, relPath).not.toContain('Showing records saved on this device');
      expect(content, relPath).not.toContain('Local finance data could not be loaded');
    }

    // Preserve onboarding currency detection and profileForm timezone offset parsing.
    expect(readFileSync(join(repoRoot, 'apps/web/app/onboarding/screen.tsx'), 'utf8')).toContain(
      "startsWith('en-US')",
    );
    expect(readFileSync(join(repoRoot, 'apps/mobile/app/(auth)/onboarding.tsx'), 'utf8')).toContain(
      "startsWith('en-US')",
    );
    expect(
      readFileSync(join(repoRoot, 'packages/ui/src/finance/profileForm.ts'), 'utf8'),
    ).toContain("new Intl.DateTimeFormat('en-US'");
  });
});
