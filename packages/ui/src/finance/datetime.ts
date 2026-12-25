const MAX_DATE_FORMATTERS = 64;
const transactionDateFormatters = new Map<string, Intl.DateTimeFormat>();

// Resolve once per render so prepared rows follow changes to either device default.
export function resolveTransactionDateOptions(timeZone?: string): {
  locale?: string;
  timeZone?: string;
} {
  const profileTimeZone = timeZone || undefined;
  try {
    const defaults = new Intl.DateTimeFormat().resolvedOptions();
    return {
      locale: defaults.locale || undefined,
      timeZone: profileTimeZone ?? (defaults.timeZone || undefined),
    };
  } catch {
    return { timeZone: profileTimeZone };
  }
}

export function formatTransactionDate(
  occurredAt: number,
  hasTime?: boolean,
  timeZone?: string,
  locale?: string,
): string {
  const includeTime = hasTime === true;
  if (!timeZone || !locale) {
    // Format against the live runtime whenever either default is implicit.
    return new Intl.DateTimeFormat(locale || undefined, {
      dateStyle: 'medium',
      ...(includeTime ? { timeStyle: 'short' } : {}),
      ...(timeZone ? { timeZone } : {}),
    }).format(occurredAt);
  }
  const cacheKey = `${includeTime ? '1' : '0'}:${locale}:${timeZone}`;
  let formatter = transactionDateFormatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      ...(includeTime ? { timeStyle: 'short' } : {}),
      timeZone,
    });
    if (transactionDateFormatters.size >= MAX_DATE_FORMATTERS) {
      const oldestKey = transactionDateFormatters.keys().next().value;
      if (oldestKey !== undefined) transactionDateFormatters.delete(oldestKey);
    }
    transactionDateFormatters.set(cacheKey, formatter);
  }
  return formatter.format(occurredAt);
}

export function formDateLabel(
  occurredAt: number,
  hasTime: boolean,
  now: Date = new Date(),
): string {
  const date = new Date(occurredAt);
  const today = new Date(now.getTime());
  const yesterday = new Date(now.getTime());
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = same(date, today)
    ? 'Today'
    : same(date, yesterday)
      ? 'Yesterday'
      : date.toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
        });
  return hasTime
    ? `${day}, ${date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
    : day;
}
