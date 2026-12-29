import { formatMinor } from '../../finance/money';
import { buildGoalWidgetModel, type GoalWidgetRow } from './model';

type GoalTargetRow = Readonly<{
  /** Only a current view ordinal, never a provider goal ID. */
  key: number;
  name: string;
  completionLabel: string;
  targetDateSuffix: string;
  targetLabel: string;
  monthlyLabel: string;
}>;

export type GoalTargetPresentation = Readonly<{
  scopeLabel: string | null;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  coverage: 'complete' | 'partial' | 'unknown';
  message: string;
  hasMore: boolean | null;
  rows: readonly GoalTargetRow[];
}>;

/** The model establishes the valid integer instant. Calendar text explicitly
 * uses UTC and preserves an observed epoch-zero date rather than truthiness. */
function utcDay(at: number | null): string | null {
  return at === null ? null : new Date(at).toISOString().slice(0, 10) + ' UTC';
}

/** Use the existing canonical exact formatter. Unsupported currency or
 * formatting failure is unavailable, never a raw integer or a new currency. */
function money(amount: bigint | null, currency: string): string | null {
  if (amount === null) return null;
  try {
    const formatted = formatMinor(amount, currency);
    return typeof formatted === 'string' && formatted.trim().length > 0 && formatted.length <= 256 &&
      !/[\u0000-\u001f\u007f-\u009f]/.test(formatted) ? formatted : null;
  } catch {
    return null;
  }
}

function rowCopy(row: GoalWidgetRow, key: number): Readonly<{ view: GoalTargetRow; amountUnavailable: boolean }> {
  const target = money(row.targetAmountMinor, row.currency);
  const monthly = money(row.monthlyContributionMinor, row.currency);
  const completed = utcDay(row.completedAt);
  const targetDate = utcDay(row.targetDate);
  return {
    amountUnavailable: target === null || (row.monthlyContributionMinor !== null && monthly === null),
    view: {
      key,
      name: row.name,
      completionLabel: completed === null ? 'Completion not reported' : 'Completion recorded: ' + completed,
      targetDateSuffix: ' · Target date: ' + (targetDate ?? 'Unavailable'),
      targetLabel: 'Target (' + row.currency + '): ' + (target ?? 'Unavailable'),
      monthlyLabel: 'Monthly plan (' + row.currency + '): ' + (monthly ?? 'Unavailable'),
    },
  };
}

/** Ordinary goal metadata only. Reuse the actual #523 model's independent
 * current grant, stamps, duplicate handling and pagination/coverage. Never
 * supply contribution or account snapshots or construct an authority proof. */
export function buildGoalTargetPresentation(
  expected: unknown, goalsSnapshot: unknown, nowMs: number,
): GoalTargetPresentation {
  const model = buildGoalWidgetModel(expected, goalsSnapshot, null, null, nowMs);
  const resource = model.goals;
  const copies = resource.rows.map(rowCopy);
  const amountUnavailable = copies.some(copy => copy.amountUnavailable);
  const status = resource.status === 'ready' && amountUnavailable ? 'partial' : resource.status;
  let message: string;
  switch (status) {
    case 'ready':
      message = 'All returned goal metadata pages received.';
      break;
    case 'empty':
      message = 'No goal metadata returned in the complete response.';
      break;
    case 'partial':
      message = resource.coverage === 'complete'
        ? 'All returned goal metadata pages received; some amounts are unavailable.'
        : (resource.coverage === 'unknown'
          ? 'Coverage of returned goal metadata pages is unknown.'
          : 'Some returned goal metadata or pages may be incomplete.') +
          (amountUnavailable ? ' Some reported amounts are unavailable.' : '');
      break;
    case 'loading':
      message = 'Loading goal metadata…';
      break;
    case 'unavailable':
      message = resource.reason === 'selected-account-goal-resource-not-supported'
        ? 'Goal metadata is not supported for the selected account.'
        : resource.freshness === 'stale'
          ? 'Goal metadata is stale; earlier rows are hidden.'
          : 'Current goal metadata is unavailable.';
      break;
  }
  return {
    scopeLabel: status === 'unavailable' || !model.scope ? null : 'All accounts grant · ' + model.scope.accountLabel,
    status,
    coverage: resource.coverage,
    message,
    hasMore: status === 'unavailable' || status === 'loading' ? null : resource.hasMore,
    rows: copies.map(copy => copy.view),
  };
}
