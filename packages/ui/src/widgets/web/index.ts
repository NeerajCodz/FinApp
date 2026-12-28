import { FINANCE_WIDGET_CATALOG, type FinanceWidgetId } from '../catalog';
import { TransactionListWidget } from '../transactions/web/TransactionListWidget';

export { FINANCE_WIDGET_CATALOG, type FinanceWidgetId };
export {
  TransactionListWidget,
  type TransactionListWidgetProps,
} from '../transactions/web/TransactionListWidget';
export type {
  TransactionWidgetDisplayContext,
  TransactionWidgetDisplayStamp,
  TransactionWidgetFormatter,
  TransactionWidgetItem,
  TransactionWidgetMinor,
  TransactionWidgetScope,
  TransactionWidgetSnapshot,
} from '../transactions/model';

export const FINANCE_WIDGETS = Object.freeze({
  'transaction-list': Object.freeze({
    ...FINANCE_WIDGET_CATALOG['transaction-list'],
    Component: TransactionListWidget,
  }),
});

export function findFinanceWidget(id: unknown) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(FINANCE_WIDGETS, id)
    ? FINANCE_WIDGETS[id as FinanceWidgetId]
    : undefined;
}
