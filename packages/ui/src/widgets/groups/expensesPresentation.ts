import { buildGroupWidgetModel, type GroupExpenseRow } from './model';

/** Caller must compose the reviewed canonical #518 FinApp exact formatter. */
export type GroupExpenseFormatter = (minor: bigint, currency: string) => string;

type DirectoryRow = Readonly<{
  /** Ephemeral display ordinal, never an expense identity. */
  key: number;
  title: string;
  secondary: string;
  amountText: string | null;
}>;

export type GroupExpensePresentation = Readonly<{
  scopeLabel: string | null;
  windowLabel: string | null;
  asOfLabel: string | null;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  coverage: 'complete' | 'partial' | 'unknown';
  message: string;
  hasMore: boolean | null;
  rows: readonly DirectoryRow[];
}>;

function utc(at: number): string {
  return new Date(at).toISOString().replace('T', ' ').replace('Z', ' UTC');
}

function formatted(formatMinor: GroupExpenseFormatter, amount: bigint, currency: string): string | null {
  try {
    const text = formatMinor(amount, currency);
    return typeof text === 'string' && text.trim().length > 0 && text.length <= 256 &&
      !/[\u0000-\u001f\u007f-\u009f]/.test(text) ? text : null;
  } catch {
    return null;
  }
}

function rowCopy(row: GroupExpenseRow, key: number, formatMinor: GroupExpenseFormatter): DirectoryRow {
  return {
    key,
    title: row.title,
    secondary: 'Reported at: ' + utc(row.occurredAt) + ' · Currency: ' + row.currency,
    amountText: formatted(formatMinor, row.amountMinor, row.currency),
  };
}

/** Uses corrected #536 current stamps, group/window/membership and duplicate
 * preflight. Preserve an independently authorized existing roster if supplied;
 * no roster fetch, action, provider call, grant creation or ledger logic. */
export function buildGroupExpensePresentation(
  expected: unknown, expenseSnapshot: unknown, memberSnapshot: unknown,
  nowMs: number, formatMinor: GroupExpenseFormatter,
): GroupExpensePresentation {
  const model = buildGroupWidgetModel(expected, { expenses: expenseSnapshot, members: memberSnapshot }, nowMs);
  const expenses = model.expenses;
  const group = expenses.status === 'unavailable' ? null : model.scope?.group ?? null;
  const rows = expenses.rows.map((row, key) => rowCopy(row, key, formatMinor));
  const amountUnavailable = rows.some(row => row.amountText === null);
  const status = expenses.status === 'ready' && amountUnavailable ? 'partial' : expenses.status;
  let message: string;
  switch (status) {
    case 'ready':
      message = 'All returned expense pages received for this window.';
      break;
    case 'empty':
      message = 'No expense rows returned in the complete response for this window.';
      break;
    case 'partial':
      message = expenses.coverage === 'complete'
        ? 'Returned expense pages received; some reported amounts are unavailable.'
        : (expenses.coverage === 'unknown'
          ? 'Coverage of returned expense pages is unknown.'
          : 'Some returned expense rows or pages may be incomplete.') +
          (amountUnavailable ? ' Some reported amounts are unavailable.' : '');
      break;
    case 'loading':
      message = 'Loading group expense rows…';
      break;
    case 'unavailable':
      message = expenses.reason === 'selected-account-group-resource-not-supported'
        ? 'Group expenses are not supported for the selected account.'
        : expenses.reason === 'observation-not-current'
          ? 'Group expense observation is not current; earlier rows are hidden.'
          : 'Current group expenses are unavailable.';
      break;
  }
  return {
    scopeLabel: group ? 'All accounts grant · selected group' : null,
    windowLabel: group ? 'Reported window: ' + utc(group.window.startAt) + ' inclusive to ' +
      utc(group.window.endAt) + ' exclusive' : null,
    asOfLabel: expenses.asOfMs === null ? null : 'Observed at: ' + utc(expenses.asOfMs),
    status, coverage: expenses.coverage, message,
    hasMore: status === 'unavailable' || status === 'loading' ? null : expenses.hasMore,
    rows,
  };
}
