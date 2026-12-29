import { deriveCategoryBudgetModel } from './model';

type DirectoryRow = Readonly<{
  /** Ephemeral display ordinal, never a provider identity. */
  key: number;
  name: string;
  icon: string | null;
  valuationCurrencyLabel: string;
}>;

export type CategoryDirectoryPresentation = Readonly<{
  scopeLabel: string | null;
  status: 'metadata-only' | 'partial' | 'empty' | 'loading' | 'unavailable';
  message: string;
  hasMore: boolean;
  rows: readonly DirectoryRow[];
}>;

/** Current categories-only returned identity page. The corrected #530 model
 * validates the scope/generation/window and rejects duplicate identities.
 * The public category query strips legacy kind and omits the explicit
 * monthly observation window; do not present amounts, kind, activity or
 * limit fields, even if a richer synthetic row reaches the model. */
export function buildCategoryDirectoryPresentation(
  expected: unknown, categorySnapshot: unknown, nowMs: number,
): CategoryDirectoryPresentation {
  const model = deriveCategoryBudgetModel(expected, categorySnapshot, undefined, nowMs);
  const resource = model.categories;
  const scopeLabel = model.scope ? 'All accounts grant · ' + model.scope.accountLabel : null;
  let status: CategoryDirectoryPresentation['status'];
  let message: string;
  switch (resource.status) {
    case 'empty':
      status = 'empty';
      message = 'No category identity metadata returned in the complete response.';
      break;
    case 'ready':
    case 'partial':
      // The category model is intentionally partial for unobserved amounts,
      // even when the entire returned identity page chain is complete.
      // Do not call the directory complete when identity coverage is unknown.
      status = resource.coverage === 'complete' ? 'metadata-only' : 'partial';
      message = status === 'metadata-only'
        ? 'All returned category identity pages received.'
        : 'Some returned category identities or pages may be incomplete.';
      break;
    case 'loading':
      status = 'loading';
      message = 'Loading category metadata…';
      break;
    case 'unavailable':
      status = 'unavailable';
      message = resource.reason === 'selected-account-derived-unsupported'
        ? 'Category metadata is not supported for the selected account.'
        : resource.freshness === 'stale'
          ? 'Category metadata is stale; earlier rows are hidden.'
          : 'Current category metadata is unavailable.';
      break;
  }
  return {
    scopeLabel,
    status,
    message,
    hasMore: resource.hasMore,
    rows: resource.rows.map((row, key) => ({
      key,
      name: row.name,
      icon: row.icon,
      valuationCurrencyLabel: 'Reported valuation currency: ' + (row.currency ?? 'Unavailable'),
    })),
  };
}
