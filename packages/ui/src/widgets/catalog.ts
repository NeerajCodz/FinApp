/** Only implemented normal FinApp widgets are listed here. MCP tool outputs are separate. */
export const FINANCE_WIDGET_CATALOG = Object.freeze({
  'transaction-list': Object.freeze({
    id: 'transaction-list',
    title: 'Transactions',
    kind: 'widget',
    version: 1,
    platform: 'web',
  }),
} as const);

export type FinanceWidgetId = keyof typeof FINANCE_WIDGET_CATALOG;
