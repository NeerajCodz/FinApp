import { useMemo } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { mergeGroupRecords, type GroupRecord } from '../lib/groupRecords';
import { useLocalRecords } from './useLocalRecords';

export type GroupMemberSummary = {
  id: string;
  displayName: string;
  username?: string;
  avatarId?: string;
  avatarUrl?: string | null;
  role?: string;
};

type GroupDetails = Record<string, { members?: GroupMemberSummary[] } | null | undefined>;

export function useGroupRecords(userId: string | null, isConnected: boolean) {
  const local = useLocalRecords<GroupRecord>(userId, 'group');
  const cloud = useQuery(api.groups.queries.list, userId && isConnected ? {} : 'skip');
  const rosters = useQuery(api.groups.queries.rosters, userId && isConnected ? {} : 'skip');
  const data = useMemo(() => mergeGroupRecords(local.data ?? [], cloud ?? []), [cloud, local.data]);
  const groupDetails = useMemo<GroupDetails>(() => {
    const details: GroupDetails = {};
    if (!rosters) return details;
    for (const [groupId, members] of Object.entries(rosters)) {
      details[`detail:${groupId}`] = { members };
    }
    return details;
  }, [rosters]);
  return {
    ...local,
    data,
    groupDetails,
    loading: local.loading || Boolean(userId && isConnected && cloud === undefined),
  };
}
