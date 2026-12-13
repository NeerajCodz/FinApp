/**
 * Money presentation for FinAI tool results and cards. Re-exports the shared money presenter
 * alongside FinAI-specific formatting and parsing helpers.
 */

import { currencyDigits, formatMinor, presentMoney } from '../shared/moneyPresent';

export { currencyDigits, formatMinor, presentMoney };

/** Absolute value formatted, for cards that show direction with tone instead of a sign. */
export function formatAbsMinor(value: bigint, currency: string): string {
  return formatMinor(value < 0n ? -value : value, currency);
}

/** Parses a decimal amount ("125.5") into minor units for a currency, or null. */
export function parseMajorToMinor(value: string | number, currency: string): bigint | null {
  const text = typeof value === 'number' ? String(value) : value.trim();
  const match = /^(\d{1,15})(?:\.(\d{1,6}))?$/.exec(text);
  if (!match) return null;
  const digits = currencyDigits(currency);
  const fraction = match[2] ?? '';
  if (fraction.length > digits && /[1-9]/.test(fraction.slice(digits))) return null;
  const padded = fraction.slice(0, digits).padEnd(digits, '0');
  return BigInt(match[1]!) * 10n ** BigInt(digits) + (digits ? BigInt(padded || '0') : 0n);
}

/** "Nov 3" in the given IANA timezone; falls back to UTC for a missing or unknown zone. */
export function shortDate(timestamp: number, timeZone?: string): string {
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  try {
    return new Date(timestamp).toLocaleDateString('en', {
      ...options,
      timeZone: timeZone || 'UTC',
    });
  } catch {
    return new Date(timestamp).toLocaleDateString('en', { ...options, timeZone: 'UTC' });
  }
}
