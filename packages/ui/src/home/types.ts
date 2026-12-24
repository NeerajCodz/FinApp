import type { ReactNode } from 'react';
import type { HomeDashboardData } from './model';

export type HomeAccountOption = { id: string; name: string; currency: string };
export type HomeOtherCurrencyAccounts = { currency: string; count: number };

export type HomeDashboardProps = {
  data: HomeDashboardData;
  accounts: readonly HomeAccountOption[];
  selectedAccountId: string;
  search: string;
  dateLabel: string;
  currency: string;
  currencies?: readonly string[];
  onCurrencyChange?: (currency: string) => void;
  otherCurrencyAccounts?: readonly HomeOtherCurrencyAccounts[];
  onSearchChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onChooseDate: () => void;
  onOpenSync?: () => void;
  syncLabel?: string;
  syncIcon?: ReactNode;
  notificationCount?: number;
  onOpenNotifications?: () => void;
  onOpenTransaction: (id: string) => void;
  onSeeAllTransactions: () => void;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
  onSeeAllBills: () => void;
};
