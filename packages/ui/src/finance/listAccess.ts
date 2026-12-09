export type ListRole = 'owner' | 'editor' | 'viewer';

type ListAccess = { role?: ListRole; access?: 'owner' | 'shared' };

export function listRole(list: ListAccess): ListRole {
  return list.role ?? (list.access === 'owner' ? 'owner' : 'viewer');
}

export const listRoleLabel: Record<ListRole, string> = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
};

export function isListShared(
  list: ListAccess & {
    isShared?: boolean;
    shareMode?: string;
    publicToken?: string;
    members?: readonly { isSelf?: boolean }[];
    links?: readonly { revokedAt?: number; expiresAt?: number }[];
  },
): boolean {
  if (list.isShared !== undefined) return list.isShared;
  if (listRole(list) !== 'owner') return true;
  if (list.publicToken || list.members?.some((member) => !member.isSelf)) return true;
  if (list.links?.some((link) => !link.revokedAt && (link.expiresAt ?? Infinity) > Date.now()))
    return true;
  return !list.members && !list.links && (list.shareMode === 'people' || list.shareMode === 'link');
}
