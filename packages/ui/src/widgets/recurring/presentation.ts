import { formatFrequencyInterval } from '../../finance/recurringCadence';
import { buildFinanceRecurringModel, type RecurringScheduleRule } from './model';

type DateField = RecurringScheduleRule['nextOccurrence'];
type ScheduleRow = Readonly<{
  /** Ephemeral display ordinal, not a provider rule identity. */
  key: number;
  name: string;
  cadence: string;
  nextLabel: string;
  endLabel: string;
  enabledLabel: string;
  autoCreateLabel: string;
}>;

function utc(at: number): string {
  return new Date(at).toISOString().replace('T', ' ').replace('Z', ' UTC');
}

function reportedDate(field: DateField): string {
  switch (field.kind) {
    case 'reported': return utc(field.epochMs);
    case 'reported-zero': return 'Reported zero timestamp (no date inferred)';
    case 'not-returned': return 'Not returned';
    case 'invalid': return 'Invalid reported timestamp';
  }
}

function flag(value: boolean | null): string {
  return value === true ? 'Yes' : value === false ? 'No' : 'Unavailable';
}

function rowCopy(row: RecurringScheduleRule, ordinal: number): ScheduleRow {
  // The native FinApp helper intentionally defaults unknown intervals to one.
  // Here both fields must be valid model values before that helper is called.
  const cadence = row.frequency !== null && row.interval !== null
    ? formatFrequencyInterval(row.frequency, row.interval)
    : 'Frequency or interval unavailable';
  return {
    key: ordinal,
    name: row.name,
    cadence,
    nextLabel: 'Reported next: ' + reportedDate(row.nextOccurrence),
    endLabel: 'Reported end: ' + reportedDate(row.endDate),
    enabledLabel: 'Enabled flag: ' + flag(row.enabled),
    autoCreateLabel: 'Auto-create flag: ' + flag(row.autoCreate),
  };
}

export type RecurringDirectoryPresentation = Readonly<{
  scopeLabel: string | null;
  status: 'ready' | 'empty' | 'partial' | 'loading' | 'unavailable';
  message: string;
  asOfLabel: string | null;
  hasMore: boolean | null;
  rows: readonly ScheduleRow[];
}>;

/** Presentation of the actual #526 current observation, not a data loader,
 * account grant, recurrence engine, or schedule/action interface. */
export function buildRecurringDirectoryPresentation(
  expected: unknown, snapshot: unknown, nowMs: number,
): RecurringDirectoryPresentation {
  const model = buildFinanceRecurringModel(expected, snapshot, { ruleId: null, calendar: null }, nowMs);
  const scopeLabel = model.scope ? 'All accounts grant · ' + model.scope.accountLabel : null;
  const rules = model.rules;
  let message: string;
  switch (rules.status) {
    case 'ready':
      message = 'All returned pages received.';
      break;
    case 'empty':
      message = 'No schedule metadata returned in the complete response.';
      break;
    case 'partial':
      message = rules.reason === 'some-rule-metadata-incomplete'
        ? 'Some returned schedule metadata is incomplete; this view may not contain all returned rules.'
        : 'Returned pages are incomplete or their coverage is unknown.';
      break;
    case 'loading':
      message = 'Loading recurring schedule metadata…';
      break;
    case 'unavailable':
      message = rules.reason === 'selected-account-recurring-resource-not-supported'
        ? 'Recurring schedule metadata is not supported for the selected account.'
        : rules.reason === 'stale-observation'
          ? 'Recurring schedule metadata is stale; earlier rows are hidden.'
          : 'Current recurring schedule metadata is unavailable.';
      break;
  }
  return {
    scopeLabel,
    status: rules.status,
    message,
    asOfLabel: rules.asOfMs === null ? null : 'Observed at: ' + utc(rules.asOfMs),
    hasMore: rules.hasMore,
    rows: rules.rows.map(rowCopy),
  };
}
