export function applyContribution(
  previousMinor: bigint,
  contributionMinor: bigint,
  targetMinor: bigint,
): { contributed: bigint; complete: boolean } {
  if (contributionMinor <= 0n || targetMinor <= 0n) throw new Error('INVALID_GOAL');
  const contributed = previousMinor + contributionMinor;
  return { contributed, complete: contributed >= targetMinor };
}

export type GoalReminderSchedule = 'weekly' | 'monthly';

/** Returns a deterministic UTC period key (`YYYY-Www` for weekly, `YYYY-MM` for monthly). */
export function goalReminderPeriodKey(frequency: GoalReminderSchedule, now: number): string {
  const date = new Date(now);
  if (frequency === 'monthly') {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }
  // ISO 8601 week number in UTC.
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function goalReminderEventKey(
  goalId: string,
  frequency: GoalReminderSchedule,
  now: number,
): string {
  return `goal:${goalId}:reminder:${frequency}:${goalReminderPeriodKey(frequency, now)}`;
}
