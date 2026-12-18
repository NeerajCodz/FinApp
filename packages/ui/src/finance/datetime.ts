const MAX_DATE_FORMATTERS = 64;
const transactionDateFormatters = new Map<string, Intl.DateTimeFormat>();

// Resolve during rendering so memoized rows follow device timezone changes.
export function resolveTransactionTimeZone(timeZone?: string): string | undefined {
  if (timeZone) return timeZone;
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function formatTransactionDate(
  occurredAt: number,
  hasTime?: boolean,
  timeZone?: string,
): string {
  const includeTime = hasTime === true;
  if (!timeZone) {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      ...(includeTime ? { timeStyle: 'short' } : {}),
    }).format(occurredAt);
  }
  const cacheKey = `${includeTime ? '1' : '0'}:${timeZone}`;
  let formatter = transactionDateFormatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, {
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
