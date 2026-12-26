import type { WidgetDefinition } from '../types';
import { accountWidgets } from './accounts';
import { balanceWidgets } from './balances';
import { cashflowWidgets } from './cashflow';
import { categoryWidgets } from './categories';
import { coreWidgets } from './core';
import { goalWidgets } from './goals';
import { groupWidgets } from './groups';
import { incomeWidgets } from './income';
import { linkedWidgets } from './linked';
import { listWidgets } from './lists';
import { finaiWidgets, insightWidgets, securityWidgets, settingsWidgets } from './insights';
import { recurringWidgets } from './recurring';
import { chatWidgets, notificationWidgets, peopleWidgets, trashWidgets } from './social';
import { spendingWidgets } from './spending';
import { widgetPreview } from './preview';
import { transactionWidgets } from './transactions';

/** Every widget in catalog order. Add new domain modules here. */
export const allWidgets: WidgetDefinition[] = [
  ...coreWidgets,
  ...balanceWidgets,
  ...accountWidgets,
  ...transactionWidgets,
  ...listWidgets,
  ...spendingWidgets,
  ...incomeWidgets,
  ...cashflowWidgets,
  ...categoryWidgets,
  ...goalWidgets,
  ...recurringWidgets,
  ...groupWidgets,
  ...peopleWidgets,
  ...chatWidgets,
  ...notificationWidgets,
  ...trashWidgets,
  ...insightWidgets,
  ...finaiWidgets,
  ...settingsWidgets,
  ...securityWidgets,
  ...linkedWidgets,
  widgetPreview,
];
