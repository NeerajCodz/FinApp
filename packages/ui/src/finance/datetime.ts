export function formatTransactionDate(
  occurredAt: number,
  hasTime?: boolean,
  timeZone?: string,
): string {
  const includeTime = hasTime === true;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    ...(includeTime ? { timeStyle: 'short' } : {}),
    ...(timeZone ? { timeZone } : {}),
  }).format(occurredAt);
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
