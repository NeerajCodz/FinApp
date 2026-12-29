/** Existing normal FinApp recurrence label, extracted without behavior change.
 * Portable callers must prove both frequency and interval before using it. */
export function formatFrequencyInterval(frequency?: string, interval?: number): string {
  const count = Math.max(1, Number(interval ?? 1));
  const unitMap: Record<string, [string, string]> = {
    daily: ['day', 'days'],
    weekly: ['week', 'weeks'],
    monthly: ['month', 'months'],
    yearly: ['year', 'years'],
    custom: ['day', 'days'],
  };
  const unit = frequency ? unitMap[frequency] : undefined;
  if (!unit) return frequency ?? 'Not set';
  return `Every ${count} ${count === 1 ? unit[0] : unit[1]}`;
}

