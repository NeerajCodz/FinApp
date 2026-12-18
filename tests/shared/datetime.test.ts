import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTransactionDate } from '../../packages/ui/src/finance/datetime';

describe('formatTransactionDate', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('matches Intl.DateTimeFormat output for hasTime true/false and with/without timeZone', () => {
    const timestamps = [
      Date.UTC(2026, 0, 15, 9, 30, 0),
      Date.UTC(2026, 6, 4, 23, 45, 0),
      Date.UTC(2025, 11, 31, 0, 5, 0),
    ];

    for (const ts of timestamps) {
      expect(formatTransactionDate(ts, false)).toBe(
        new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(ts),
      );
      expect(formatTransactionDate(ts, undefined)).toBe(
        new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(ts),
      );
      expect(formatTransactionDate(ts, true)).toBe(
        new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(ts),
      );
      expect(formatTransactionDate(ts, false, 'UTC')).toBe(
        new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(ts),
      );
      expect(formatTransactionDate(ts, true, 'Asia/Kolkata')).toBe(
        new Intl.DateTimeFormat(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Kolkata',
        }).format(ts),
      );
      expect(formatTransactionDate(ts, false, '')).toBe(
        new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(ts),
      );
    }
  });

  it('reuses cached Intl.DateTimeFormat instances for identical key combinations', () => {
    const OriginalDateTimeFormat = Intl.DateTimeFormat;
    let instantiations = 0;
    const SpyDateTimeFormat = function (
      this: unknown,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      instantiations += 1;
      return new OriginalDateTimeFormat(locales, options);
    } as unknown as typeof Intl.DateTimeFormat;
    SpyDateTimeFormat.supportedLocalesOf = OriginalDateTimeFormat.supportedLocalesOf;

    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(SpyDateTimeFormat);

    const ts1 = Date.UTC(2026, 2, 10, 14, 15, 0);
    const ts2 = Date.UTC(2026, 2, 11, 16, 45, 0);

    // Use a timezone unlikely to be populated by earlier tests
    const first = formatTransactionDate(ts1, true, 'Pacific/Chatham');
    const second = formatTransactionDate(ts2, true, 'Pacific/Chatham');
    expect(instantiations).toBe(1);
    expect(first).not.toBe(second);

    // Different hasTime creates a separate formatter
    formatTransactionDate(ts1, false, 'Pacific/Chatham');
    expect(instantiations).toBe(2);

    // Subsequent calls reuse both formatters
    formatTransactionDate(ts2, false, 'Pacific/Chatham');
    formatTransactionDate(ts1, true, 'Pacific/Chatham');
    expect(instantiations).toBe(2);
  });

  it('bounds the formatter cache at 64 entries and evicts oldest entries', () => {
    const OriginalDateTimeFormat = Intl.DateTimeFormat;
    let instantiations = 0;
    const SpyDateTimeFormat = function (
      this: unknown,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      instantiations += 1;
      return new OriginalDateTimeFormat(locales, options);
    } as unknown as typeof Intl.DateTimeFormat;
    SpyDateTimeFormat.supportedLocalesOf = OriginalDateTimeFormat.supportedLocalesOf;

    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(SpyDateTimeFormat);

    const ts = Date.UTC(2026, 4, 1, 12, 0, 0);
    const timeZones = [
      'Africa/Abidjan',
      'Africa/Accra',
      'Africa/Algiers',
      'Africa/Cairo',
      'Africa/Casablanca',
      'Africa/Johannesburg',
      'Africa/Lagos',
      'Africa/Nairobi',
      'America/Anchorage',
      'America/Argentina/Buenos_Aires',
      'America/Bogota',
      'America/Caracas',
      'America/Chicago',
      'America/Denver',
      'America/Halifax',
      'America/Lima',
      'America/Los_Angeles',
      'America/Mexico_City',
      'America/New_York',
      'America/Phoenix',
      'America/Santiago',
      'America/Sao_Paulo',
      'America/St_Johns',
      'America/Toronto',
      'America/Vancouver',
      'Asia/Bangkok',
      'Asia/Colombo',
      'Asia/Dhaka',
      'Asia/Dubai',
      'Asia/Hong_Kong',
      'Asia/Jakarta',
      'Asia/Jerusalem',
      'Asia/Karachi',
      'Asia/Kathmandu',
      'Asia/Kuala_Lumpur',
      'Asia/Manila',
      'Asia/Riyadh',
      'Asia/Seoul',
      'Asia/Shanghai',
      'Asia/Singapore',
      'Asia/Taipei',
      'Asia/Tehran',
      'Asia/Tokyo',
      'Atlantic/Azores',
      'Atlantic/Reykjavik',
      'Australia/Adelaide',
      'Australia/Brisbane',
      'Australia/Darwin',
      'Australia/Melbourne',
      'Australia/Perth',
      'Australia/Sydney',
      'Europe/Amsterdam',
      'Europe/Athens',
      'Europe/Berlin',
      'Europe/Brussels',
      'Europe/Dublin',
      'Europe/Helsinki',
      'Europe/Istanbul',
      'Europe/Lisbon',
      'Europe/London',
      'Europe/Madrid',
      'Europe/Moscow',
      'Europe/Oslo',
      'Europe/Paris',
      'Europe/Prague',
    ];

    // Fill 65 distinct keys (exceeding the 64-entry cap)
    for (const tz of timeZones) {
      formatTransactionDate(ts, false, tz);
    }
    const afterFill = instantiations;
    expect(afterFill).toBe(65);

    // Re-requesting the very first timezone must miss because it was evicted
    formatTransactionDate(ts, false, timeZones[0]);
    expect(instantiations).toBe(afterFill + 1);
  });
});
