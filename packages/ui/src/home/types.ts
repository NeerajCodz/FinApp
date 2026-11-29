import type { ReactNode } from 'react';
import type { HomeDashboardData } from './model';

export type HomePerson = {
  id: string;
  username?: string;
  name: string;
  avatarId?: string;
  image?: string | null;
  transactionCount: number;
  amountMinor: bigint;
};

export type HomeAccountOption = { id: string; name: string; currency: string };

export type HomeDashboardProps = {
  data: HomeDashboardData;
  people: readonly HomePerson[];
  peopleLoading: boolean;
  peopleError: boolean;
  accounts: readonly HomeAccountOption[];
  selectedAccountId: string;
  search: string;
  dateLabel: string;
  currency: string;
  onSearchChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onChooseDate: () => void;
  onOpenSync?: () => void;
  syncLabel?: string;
  syncIcon?: ReactNode;
  notificationCount?: number;
  onOpenNotifications?: () => void;
  /** Opens Analytics from the cash-flow card; web links to `/analytics` when omitted. */
  onOpenAnalytics?: () => void;
  onOpenTransaction: (id: string) => void;
  onSeeAllTransactions: () => void;
  onOpenGoal: (id: string) => void;
  onSeeAllGoals: () => void;
  onOpenCategory: (id: string) => void;
  onSeeAllCategories: () => void;
  onOpenGroup: (id: string) => void;
  onSeeAllGroups: () => void;
  onOpenPerson: (username: string) => void;
  onSeeAllBills: () => void;
};
