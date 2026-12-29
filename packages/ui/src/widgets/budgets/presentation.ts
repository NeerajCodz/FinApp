import { deriveCategoryBudgetModel, type BudgetAmounts, type BudgetWidgetRow } from '../categories/model';

/** Caller must supply the reviewed canonical #518 FinApp formatter, not a
 * floating-point conversion, fallback currency or new formatter. */
export type BudgetDirectoryFormatter = (minor: bigint, currency: string) => string;
type AmountPresentation = Readonly<{
  limitText: string;
  spentText: string;
  remainingText: string;
  usageLabel: string;
  statusLabel: string;
  meterTone: 'income' | 'warning' | 'expense';
  meterBasisPoints: number;
}>;
type DirectoryRow = Readonly<{
  /** Ephemeral display ordinal only, never a provider identity. */
  key: number;
  name: string;
  icon: string | null;
  currencyLabel: string;
  monthLabel: string;
  amounts: AmountPresentation | null;
}>;

export type BudgetDirectoryPresentation = Readonly<{
  scopeLabel: string | null;
  status: 'ready' | 'partial' | 'empty' | 'loading' | 'unavailable';
  message: string;
  hasMore: boolean;
  rows: readonly DirectoryRow[];
}>;

/** Exact signed basis points, already validated by #530 against the
 * provider's reported percent. This is not a floating-point money ratio. */
function percentLabel(basis: bigint): string {
  const negative = basis < 0n, absolute = negative ? -basis : basis;
  const whole = absolute / 100n, fraction = absolute % 100n;
  return (negative ? '−' : '') + whole.toString() +
    (fraction === 0n ? '' : '.' + fraction.toString().padStart(2, '0')) + '%';
}

function formatted(formatMinor: BudgetDirectoryFormatter, value: bigint, currency: string): string | null {
  try {
    const text = formatMinor(value, currency);
    return typeof text === 'string' && text.trim().length > 0 && text.length <= 256 &&
      !/[\u0000-\u001f\u007f-\u009f]/.test(text) ? text : null;
  } catch {
    return null;
  }
}

function amountCopy(amounts: BudgetAmounts | null, currency: string,
  formatMinor: BudgetDirectoryFormatter): AmountPresentation | null {
  if (amounts === null) return null;
  const limit = formatted(formatMinor, amounts.limitMinor, currency);
  const spent = formatted(formatMinor, amounts.spentMinor, currency);
  const remaining = formatted(formatMinor, amounts.remainingMinor, currency);
  // Do not mix a successful subset of formatted amounts with a guessed
  // value, status or meter. Nothing monetary is rendered on failure.
  if (limit === null || spent === null || remaining === null) return null;
  let statusLabel: string;
  let meterTone: AmountPresentation['meterTone'];
  switch (amounts.status) {
    case 'normal': statusLabel = 'Normal'; meterTone = 'income'; break;
    case 'warning': statusLabel = 'Warning'; meterTone = 'warning'; break;
    case 'near-limit': statusLabel = 'Near limit'; meterTone = 'warning'; break;
    case 'exceeded':
      statusLabel = amounts.spentMinor === amounts.limitMinor ? 'At limit' : 'Over limit';
      meterTone = 'expense';
      break;
  }
  return {
    limitText: limit,
    spentText: spent,
    remainingText: remaining,
    usageLabel: 'Usage: ' + percentLabel(amounts.usedBasisPoints),
    statusLabel: 'Reported status: ' + statusLabel,
    meterTone,
    meterBasisPoints: amounts.meterBasisPoints,
  };
}

function rowCopy(row: BudgetWidgetRow, key: number, formatMinor: BudgetDirectoryFormatter): DirectoryRow {
  return {
    key,
    name: row.name,
    icon: row.icon,
    currencyLabel: 'Reported currency: ' + row.currency,
    monthLabel: 'Reported UTC month: ' + row.month,
    amounts: amountCopy(row.amounts, row.currency, formatMinor),
  };
}

/** The exact #530 model performs current resource/window/scope/duplicate
 * verification. This reads only the budgets resource and no category join. */
export function buildBudgetDirectoryPresentation(
  expected: unknown, budgetSnapshot: unknown, nowMs: number, formatMinor: BudgetDirectoryFormatter,
): BudgetDirectoryPresentation {
  const model = deriveCategoryBudgetModel(expected, undefined, budgetSnapshot, nowMs);
  const budget = model.budgets;
  const scopeLabel = model.scope ? 'All accounts grant · ' + model.scope.accountLabel : null;
  const rows = budget.rows.map((row, key) => rowCopy(row, key, formatMinor));
  const failedPresentation = rows.some(row => row.amounts === null);
  let status = budget.status;
  let message: string;
  if (status === 'ready' && failedPresentation) status = 'partial';
  switch (status) {
    case 'ready':
      message = 'All returned budget pages received.';
      break;
    case 'empty':
      message = 'No budget rows returned in the complete response.';
      break;
    case 'partial':
      message = budget.coverage === 'complete'
        ? 'Returned budget pages received; some amounts are unavailable.'
        : 'Some returned budget rows or pages may be incomplete.';
      break;
    case 'loading':
      message = 'Loading monthly budget usage…';
      break;
    case 'unavailable':
      message = budget.reason === 'selected-account-derived-unsupported'
        ? 'Budget usage is not supported for the selected account.'
        : budget.freshness === 'stale'
          ? 'Budget usage is stale; earlier rows are hidden.'
          : 'Current budget usage is unavailable.';
      break;
  }
  return { scopeLabel, status, message, hasMore: budget.hasMore, rows };
}
