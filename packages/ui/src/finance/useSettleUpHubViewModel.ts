import React from 'react';
import {
  settleAllMine,
  settleUpPlan,
  type BalanceMap,
  type SettlePerson,
  type SettleTransfer,
} from './groupSettle';

import type { QuickAccountCreateHandler } from './quickAccount';

export type SettleUpHubProps = {
  groups: readonly { id: string; name: string; currency: string; icon?: string; color?: string }[];
  selectedGroupId?: string;
  onSelectGroup: (id: string) => void;
  accounts: readonly { id: string; name: string }[];
  selectedAccountId?: string;
  onSelectAccount: (id: string) => void;
  /** Creates an active account in the group currency inline and returns its local ID. */
  onCreateAccount?: QuickAccountCreateHandler;
  status: 'loading' | 'ready' | 'unavailable' | 'no-group';
  statusMessage?: string;
  onRetry?: () => void;
  meId: string | null;
  currency: string;
  balances: BalanceMap;
  people: readonly SettlePerson[];
  /** Member to pre-select, e.g. from a "Settle first" deep link. */
  initialMemberId?: string;
  /** Why recording is blocked right now (e.g. no matching account). */
  blockedReason?: string;
  saving: boolean;
  error?: string;
  onRecord: (transfers: SettleTransfer[], note?: string) => void;
  success?: { title: string; description: string } | null;
  onDone: () => void;
  onAnother: () => void;
  onBack: () => void;
};

export function deriveSettleUpHubViewModel(p: SettleUpHubProps, chosenMemberId?: string) {
  const plan = p.meId ? settleUpPlan(p.balances, p.meId) : null;
  const selected =
    plan?.counterparts.find((item) => item.userId === chosenMemberId) ??
    (plan?.counterparts.length === 1 ? plan.counterparts[0] : undefined);
  const nameOf = (id: string) =>
    p.people.find((person) => person.id === id)?.name ?? `Member ${id.slice(-6)}`;
  const selectedGroup = p.groups.find((group) => group.id === p.selectedGroupId);
  const activePeople = p.people.filter((person) => !person.leftAt);
  const allMine = p.meId ? settleAllMine(p.balances, p.meId) : [];
  const blocked = Boolean(p.blockedReason) || p.saving;

  return {
    plan,
    selected,
    nameOf,
    selectedGroup,
    activePeople,
    allMine,
    blocked,
  };
}

export function useSettleUpHubViewModel(p: SettleUpHubProps) {
  const [chosenMemberId, setChosenMemberId] = React.useState<string | undefined>(p.initialMemberId);
  React.useEffect(() => setChosenMemberId(p.initialMemberId), [p.initialMemberId]);

  const derived = deriveSettleUpHubViewModel(p, chosenMemberId);

  const selectGroup = (id: string) => {
    setChosenMemberId(undefined);
    p.onSelectGroup(id);
  };

  return {
    ...derived,
    chosenMemberId,
    setChosenMemberId,
    selectGroup,
  };
}
