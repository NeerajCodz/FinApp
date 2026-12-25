'use client';

import { useMutation } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  useLateJoiners as useSharedLateJoiners,
  type JoinMember,
} from '@finapp/ui/finance/use-late-joiners';
import type { LocalRecord } from '@/lib/offline/repository';
import { localRecordId as recordId, recordAliases as recordIds } from './useGroupLedger';
import { toast } from 'sonner';

/**
 * Late-joiner state for a group: "joined" markers for the expense timeline, admin banners and
 * the include-in-past-expenses sheet (online only; calls groups.addMembersToExpenses).
 */
export function useLateJoiners(options: {
  cloudGroupId: string;
  currency: string;
  expenses: readonly LocalRecord[];
  participants: readonly LocalRecord[] | undefined;
  members: readonly JoinMember[];
  meId: string | null | undefined;
  isAdmin: boolean;
  isConnected: boolean;
  enabled?: boolean;
}) {
  const addMembers = useMutation(api.groups.mutations.addMembersToExpenses);
  return useSharedLateJoiners({
    ...options,
    recordId,
    recordIds,
    addMembers: ({ groupId, expenseIds, userIds }) =>
      addMembers({
        groupId: groupId as Id<'groups'>,
        expenseIds: expenseIds as Id<'transactions'>[],
        userIds: userIds as Id<'users'>[],
      }),
    onSuccess: (message, toastOptions) => toast.success(message, toastOptions),
  });
}
