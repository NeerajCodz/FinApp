import { useState } from 'react';
import type { BalanceMap } from './groupSettle';

export type GroupEditMember = {
  id: string;
  userId?: string;
  memberId?: string;
  name: string;
  username?: string;
  role: string;
  avatarId?: string;
  avatarUrl?: string;
};

export const GROUP_RETENTION_OPTIONS = [
  { value: null, label: 'Never' },
  { value: 86_400_000, label: '1 day' },
  { value: 604_800_000, label: '7 days' },
  { value: 2_592_000_000, label: '30 days' },
] as const;

export function groupEditMemberBalance(
  balances: BalanceMap | null | undefined,
  member: GroupEditMember,
): bigint | undefined {
  return balances?.[String(member.userId ?? member.memberId ?? member.id)];
}

export function filterGroupEditMembers(
  members: readonly GroupEditMember[],
  search: string,
): GroupEditMember[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...members];
  return members.filter((member) =>
    `${member.name} ${member.username ?? ''}`.toLowerCase().includes(needle),
  );
}

export function deriveGroupEditViewModel(params: {
  members: readonly GroupEditMember[];
  balances?: BalanceMap | null;
  search: string;
  saving?: string | null;
}) {
  const busy = Boolean(params.saving);
  const balanceOf = (member: GroupEditMember) => groupEditMemberBalance(params.balances, member);
  const filteredMembers = filterGroupEditMembers(params.members, params.search);

  return {
    busy,
    balanceOf,
    filteredMembers,
  };
}

export function useGroupEditViewModel(params: {
  members: readonly GroupEditMember[];
  balances?: BalanceMap | null;
  saving?: string | null;
}) {
  const [search, setSearch] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<GroupEditMember | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const derived = deriveGroupEditViewModel({
    members: params.members,
    balances: params.balances,
    search,
    saving: params.saving,
  });

  return {
    ...derived,
    search,
    setSearch,
    confirmRemove,
    setConfirmRemove,
    confirmLeave,
    setConfirmLeave,
  };
}
