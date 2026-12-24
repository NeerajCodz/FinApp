'use client';

import React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ArrowRight } from 'lucide-react';
import { Empty, ListSkeleton, useConfirm } from '@finapp/ui/web';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { toast } from 'sonner';
import {
  GroupEditScreen,
  groupErrorMessage,
  INVITATION_LINK_DEFAULT_EXPIRY_MS,
  outstandingBalance,
  outstandingBalanceFromError,
  settleFirstCounterpart,
  type InvitationLinkExpiryMs,
  type OutstandingBalance,
} from '@finapp/ui/finance';
import { useGroupLedger } from '@/lib/groups/useGroupLedger';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Group = LocalRecord & {
  name?: string;
  currency?: string;
  ownerId?: string;
  updatedAt?: number;
  icon?: string;
  color?: string;
  messageRetentionMs?: number;
};
type Member = LocalRecord & {
  groupId?: string;
  userId?: string;
  memberId?: string;
  role?: string;
  username?: string;
  displayName?: string;
  name?: string;
  avatarId?: string;
  updatedAt?: number;
};
const aliases = (record: LocalRecord) =>
  [record.id, record._id, record.cloudId].filter(
    (value): value is string => typeof value === 'string',
  );
const localId = (record: LocalRecord) => String(record.id ?? record._id ?? '');

/** You can record a payment with a member only if one of you owes and the other is owed. */
function canSettleWith(
  balances: Record<string, bigint> | null | undefined,
  meId: string | null | undefined,
  memberId: string,
) {
  const mine = (meId && balances?.[meId]) || 0n;
  const theirs = balances?.[memberId] ?? 0n;
  return (mine > 0n && theirs < 0n) || (mine < 0n && theirs > 0n);
}

export default function GroupSettingsPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const { id: routeId } = useParams<{ id: string }>();
  const { userId, isConnected } = useBrowserSync();
  const {
    records: groups,
    loading: groupsLoading,
    error: groupsError,
  } = useLocalRecords<Group>('group');
  const {
    records: allMembers,
    loading: membersLoading,
    error: membersError,
  } = useLocalRecords<Member>('groupMember');
  const [name, setName] = React.useState('');
  const [saving, setSaving] = React.useState('');
  const actionLock = React.useRef(false);
  const [successMessage, setSuccessMessage] = React.useState('');
  const [error, setError] = React.useState('');
  const [memberInput, setMemberInput] = React.useState('');
  const [iconDraft, setIconDraft] = React.useState<string>('phosphor:UsersThree');
  const [colorDraft, setColorDraft] = React.useState<string | undefined>();
  const [retentionDraft, setRetentionDraft] = React.useState<number | null>(null);
  const [invitationUrl, setInvitationUrl] = React.useState('');
  const [invitationExpiresAt, setInvitationExpiresAt] = React.useState<number>();
  const [invitationExpiryMs, setInvitationExpiryMs] = React.useState<InvitationLinkExpiryMs>(
    INVITATION_LINK_DEFAULT_EXPIRY_MS,
  );
  const [invitationBusy, setInvitationBusy] = React.useState(false);
  const [invitationError, setInvitationError] = React.useState('');
  const [invitationStatus, setInvitationStatus] = React.useState('');
  const createInvitationLink = useMutation(api.groups.mutations.createInvitationLink);
  const revokeInvitationLink = useMutation(api.groups.mutations.revokeInvitationLink);
  async function createInvitation() {
    if (!isConnected) {
      setInvitationError('You are offline. Reconnect to create an invitation link.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current) return;
    actionLock.current = true;
    setInvitationBusy(true);
    setInvitationError('');
    setInvitationStatus('');
    try {
      const result = await createInvitationLink({
        groupId: cloudGroupId as Id<'groups'>,
        expiresInMs: invitationExpiryMs,
      });
      setInvitationUrl(
        `${window.location.origin}/group/invite?token=${encodeURIComponent(result.token)}`,
      );
      setInvitationExpiresAt(result.expiresAt);
      setInvitationStatus('New link generated. Any previous active link was invalidated.');
    } catch (cause) {
      setInvitationError(describeSyncError(cause, 'Could not create an invitation link.'));
    } finally {
      actionLock.current = false;
      setInvitationBusy(false);
    }
  }
  async function revokeInvitation() {
    if (!isConnected) {
      setInvitationError('You are offline. Reconnect to revoke the invitation link.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current) return;
    actionLock.current = true;
    setInvitationBusy(true);
    setInvitationError('');
    setInvitationStatus('');
    try {
      await revokeInvitationLink({ groupId: cloudGroupId as Id<'groups'> });
      setInvitationUrl('');
      setInvitationExpiresAt(undefined);
      setInvitationStatus('Invitation link reset and revoked.');
    } catch (cause) {
      setInvitationError(describeSyncError(cause, 'Could not revoke the invitation link.'));
    } finally {
      actionLock.current = false;
      setInvitationBusy(false);
    }
  }
  async function shareInvitation() {
    if (!invitationUrl || actionLock.current) return;
    actionLock.current = true;
    setInvitationBusy(true);
    try {
      if (navigator.share) {
        await navigator.share({ title: `Join ${group?.name ?? 'my group'}`, url: invitationUrl });
        setInvitationStatus('Invitation link shared.');
      } else {
        await navigator.clipboard.writeText(invitationUrl);
        setInvitationStatus('Invitation link copied.');
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name !== 'AbortError')
        setInvitationError('Could not share the link. Select and copy it instead.');
    } finally {
      actionLock.current = false;
      setInvitationBusy(false);
    }
  }
  const updateGroupSettings = useMutation(api.groups.mutations.updateSettings);
  const updateMemberRole = useMutation(api.groups.mutations.setMemberRole);
  const transferOwnership = useMutation(api.groups.mutations.transferOwnership);
  const addGroupMember = useMutation(api.groups.mutations.addMember);
  const removeGroupMember = useMutation(api.groups.mutations.removeMember);
  const leaveGroupMutation = useMutation(api.groups.mutations.leaveGroup);
  const ledger = useGroupLedger(routeId);
  const [balanceGuard, setBalanceGuard] = React.useState<{
    memberId: string;
    memberName: string;
    self: boolean;
    balance: OutstandingBalance;
  } | null>(null);
  const group = groups.find((item) => aliases(item).includes(routeId));
  const groupIds = group ? aliases(group) : [routeId];
  const currentGroupId = group ? localId(group) : routeId;
  const groupIdentity = group ? String(group.cloudId ?? group._id ?? '') : '';
  const cloudGroupId = groupIdentity;
  const remoteGroup = useQuery(
    api.groups.queries.metadata,
    cloudGroupId ? { groupId: cloudGroupId as Id<'groups'> } : 'skip',
  );
  const localMembers = allMembers.filter(
    (member) => typeof member.groupId === 'string' && groupIds.includes(member.groupId),
  );
  const groupMembers: Member[] = remoteGroup
    ? remoteGroup.members.map((member) => ({
        id: member.id,
        groupId: cloudGroupId,
        userId: member.id,
        role: member.role,
        username: member.username,
        displayName: member.displayName,
        avatarUrl: member.avatarUrl,
        avatarId: member.avatarId,
      }))
    : localMembers;
  const remoteRole = remoteGroup?.members.find((member) => member.id === userId)?.role;
  const canManage = Boolean(
    remoteGroup && userId && (remoteGroup.ownerId === userId || remoteRole === 'admin'),
  );
  const groupCurrency = group?.currency ?? ledger.currency;
  /** Shows the "Settle first" dialog; returns true when an open balance blocks the action. */
  function guardBalance(memberId: string, memberName: string, self: boolean, cause?: unknown) {
    const balance =
      cause === undefined
        ? outstandingBalance(ledger.balances, memberId, groupCurrency)
        : outstandingBalanceFromError(cause);
    if (!balance) return false;
    setBalanceGuard({
      memberId,
      memberName,
      self,
      balance: { ...balance, currency: balance.currency || groupCurrency },
    });
    return true;
  }
  const currentRole =
    remoteGroup?.ownerId === userId ? 'Owner' : remoteRole === 'admin' ? 'Admin' : 'Member';
  const memberRows: Member[] = groupMembers.length
    ? groupMembers
    : [
        {
          id: `${currentGroupId}:owner`,
          groupId: currentGroupId,
          userId: String(group?.ownerId ?? userId ?? ''),
          displayName: 'You',
          role: 'owner',
        },
      ];
  const hasRemoteGroup = Boolean(remoteGroup);
  const nextIcon = hasRemoteGroup
    ? (remoteGroup?.icon ?? 'phosphor:UsersThree')
    : typeof group?.icon === 'string'
      ? group.icon
      : 'phosphor:UsersThree';
  const nextColor = hasRemoteGroup
    ? remoteGroup?.color
    : typeof group?.color === 'string'
      ? group.color
      : undefined;
  const nextRetention = remoteGroup?.messageRetentionMs ?? null;
  React.useEffect(() => {
    setIconDraft(nextIcon);
    setColorDraft(nextColor);
    setRetentionDraft(nextRetention);
  }, [nextIcon, nextColor, nextRetention]);

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !group || actionLock.current) return;
    if (!name.trim()) {
      setError('Enter a group name.');
      return;
    }
    const payloadGroupId = String(group._id ?? group.cloudId ?? group.id ?? '');
    actionLock.current = true;
    setSaving('name');
    setError('');
    try {
      await commitLocalWrite(
        userId,
        'group',
        'group.update',
        { ...group, name: name.trim() },
        { groupId: payloadGroupId, name: name.trim() },
        {
          recordId: currentGroupId,
          dependencies: group._id || group.cloudId ? [] : [`group:${payloadGroupId}`],
          baseUpdatedAt: typeof group.updatedAt === 'number' ? group.updatedAt : undefined,
        },
      );
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update this group.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function makeOwner(member: Member) {
    if (!isConnected) {
      setError('You are offline. Reconnect to hand over the group.');
      return;
    }
    if (!cloudGroupId || actionLock.current) return;
    const memberUserId = String(member.userId ?? member.memberId ?? '');
    const memberId = localId(member);
    if (!memberUserId || !memberId) return;
    const name = String(member.displayName ?? member.name ?? 'this member');
    const confirmed = await confirm({
      title: `Make ${name} the owner?`,
      description: 'You will stay in the group as an admin.',
      confirmLabel: 'Transfer ownership',
    });
    if (!confirmed) return;
    actionLock.current = true;
    setSaving(memberId);
    setError('');
    try {
      await transferOwnership({
        groupId: cloudGroupId as Id<'groups'>,
        newOwnerId: memberUserId as Id<'users'>,
      });
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not hand over the group.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function changeRole(member: Member, role: 'admin' | 'member') {
    if (!isConnected) {
      setError('You are offline. Reconnect to manage member roles.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current) return;
    const memberUserId = String(member.userId ?? member.memberId ?? '');
    const memberId = localId(member);
    if (!memberUserId || !memberId) return;
    actionLock.current = true;
    setSaving(memberId);
    setError('');
    try {
      await updateMemberRole({
        groupId: cloudGroupId as Id<'groups'>,
        memberUserId: memberUserId as Id<'users'>,
        role,
      });
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update this member role.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function saveGroupAppearance() {
    if (!isConnected) {
      setError('You are offline. Reconnect to update group settings.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current || !iconDraft || !colorDraft) return;
    actionLock.current = true;
    setSaving('appearance');
    setError('');
    try {
      await updateGroupSettings({
        groupId: cloudGroupId as Id<'groups'>,
        icon: iconDraft,
        color: colorDraft,
      });
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update the group appearance.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function saveRetention() {
    if (!isConnected) {
      setError('You are offline. Reconnect to update group settings.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current) return;
    actionLock.current = true;
    setSaving('retention');
    setError('');
    try {
      await updateGroupSettings({
        groupId: cloudGroupId as Id<'groups'>,
        messageRetentionMs: retentionDraft,
      });
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not update message retention.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function addMember() {
    if (!isConnected) {
      setError('You are offline. Reconnect to invite group members.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current) return;
    actionLock.current = true;
    setSaving('member-add');
    setError('');
    setSuccessMessage('');
    try {
      await addGroupMember({
        groupId: cloudGroupId as Id<'groups'>,
        username: memberInput,
      });
      setMemberInput('');
      setSuccessMessage('Invitation sent. The recipient can accept it from their notifications.');
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not add this member.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function removeMember(member: Member) {
    if (!isConnected) {
      setError('You are offline. Reconnect to manage group membership.');
      return;
    }
    if (!canManage || !cloudGroupId || actionLock.current) return;
    const memberUserId = String(member.userId ?? member.memberId ?? '');
    if (!memberUserId) return;
    const memberName = String(member.displayName ?? member.name ?? member.username ?? 'Member');
    if (guardBalance(memberUserId, memberName, false)) return;
    const memberId = localId(member);
    actionLock.current = true;
    setSaving(memberId);
    setError('');
    try {
      await removeGroupMember({
        groupId: cloudGroupId as Id<'groups'>,
        memberUserId: memberUserId as Id<'users'>,
      });
      toast.success(`${memberName} was removed`);
    } catch (cause) {
      if (!guardBalance(memberUserId, memberName, false, cause))
        setError(groupErrorMessage(cause, 'Could not remove this member.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  async function leaveGroup() {
    if (!isConnected) {
      setError('You are offline. Reconnect to leave the group.');
      return;
    }
    if (!userId || !cloudGroupId || actionLock.current) return;
    if (guardBalance(userId, 'You', true)) return;
    actionLock.current = true;
    setSaving('leave');
    setError('');
    try {
      await leaveGroupMutation({ groupId: cloudGroupId as Id<'groups'> });
      toast.success(`You left ${group?.name ?? 'the group'}`);
      router.replace('/groups');
    } catch (cause) {
      if (!guardBalance(userId, 'You', true, cause))
        setError(groupErrorMessage(cause, 'Could not leave the group.'));
    } finally {
      actionLock.current = false;
      setSaving('');
    }
  }

  if (!userId)
    return (
      <section className="finance-welcome">
        <p className="finance-kicker">GROUP SETTINGS</p>
        <h1>Keep the group in order.</h1>
        <p>Sign in to manage locally saved group details and member roles.</p>
        <Link className="finance-primary-link" href="/sign-in">
          Sign in <ArrowRight size={16} />
        </Link>
      </section>
    );
  if (groupsLoading && !group)
    return (
      <div className="finance-page finance-page--narrow">
        <ListSkeleton rows={5} />
      </div>
    );
  if (!group)
    return (
      <div className="finance-page finance-page--narrow">
        <Link className="finance-secondary-action" href="/groups">
          ‹ Groups
        </Link>
        <Empty
          title="Group unavailable offline"
          description={
            groupsError
              ? `Local group data could not be read: ${groupsError}`
              : 'Reconnect to refresh this group on the device.'
          }
        />
      </div>
    );

  return (
    <div className="finance-page finance-page--narrow">
      <GroupEditScreen
        group={{
          id: currentGroupId,
          name: group.name ?? '',
          currency: group.currency ?? '',
          ownerId: group.ownerId,
          archived: group.archivedAt !== undefined,
          icon: remoteGroup?.icon ?? group.icon,
          color: remoteGroup?.color ?? group.color,
        }}
        members={memberRows.map((member) => ({
          id: localId(member),
          userId: String(member.userId ?? member.memberId ?? ''),
          memberId: String(member.memberId ?? ''),
          name: String(member.displayName ?? member.name ?? member.username ?? 'Member'),
          username: typeof member.username === 'string' ? member.username : undefined,
          role: String(member.role ?? 'member'),
          avatarUrl: typeof member.avatarUrl === 'string' ? member.avatarUrl : undefined,
          avatarId: typeof member.avatarId === 'string' ? member.avatarId : undefined,
        }))}
        currentRole={currentRole}
        canManage={canManage}
        membersLoading={membersLoading}
        remoteLoaded={Boolean(remoteGroup)}
        error={
          error ||
          groupsError ||
          membersError ||
          (!isConnected
            ? 'Offline. Reconnect to manage group settings, invitations, and membership.'
            : undefined)
        }
        successMessage={successMessage}
        saving={saving}
        cloudGroupId={cloudGroupId}
        name={name}
        onNameChange={setName}
        onSaveName={saveName}
        icon={iconDraft}
        onIconChange={(value) => setIconDraft(value ?? 'phosphor:UsersThree')}
        color={colorDraft}
        onColorChange={setColorDraft}
        onSaveAppearance={saveGroupAppearance}
        retention={retentionDraft}
        onRetentionChange={setRetentionDraft}
        onSaveRetention={saveRetention}
        memberInput={memberInput}
        onMemberInputChange={setMemberInput}
        onAddMember={addMember}
        onChangeRole={(member, role) => void changeRole(member as Member, role)}
        onMakeOwner={(member) => void makeOwner(member as Member)}
        onRemoveMember={(member) =>
          void removeMember(
            (memberRows.find((record) => localId(record) === member.id) ?? member) as Member,
          )
        }
        meId={userId}
        balances={ledger.balances}
        balanceCurrency={groupCurrency}
        formerMembers={remoteGroup?.formerMembers.map((former) => ({
          id: former.id,
          name: former.displayName,
          avatarId: former.avatarId,
          leftAt: former.leftAt,
        }))}
        canLeave={Boolean(remoteGroup && remoteGroup.ownerId !== userId && cloudGroupId)}
        onLeave={() => void leaveGroup()}
        onReport={
          cloudGroupId
            ? () =>
                router.push(
                  `/profile/report?type=group&groupId=${encodeURIComponent(cloudGroupId)}&label=${encodeURIComponent(remoteGroup?.name ?? 'this group')}`,
                )
            : undefined
        }
        balanceGuard={balanceGuard}
        onDismissBalanceGuard={() => setBalanceGuard(null)}
        onSettleFirst={
          balanceGuard &&
          (balanceGuard.self || canSettleWith(ledger.balances, userId, balanceGuard.memberId))
            ? () => {
                const guard = balanceGuard;
                setBalanceGuard(null);
                if (!guard) return;
                const counterpart = guard.self
                  ? settleFirstCounterpart(ledger.balances, guard.memberId)
                  : guard.memberId;
                router.push(
                  `/settle/new?groupId=${encodeURIComponent(currentGroupId)}${counterpart ? `&member=${encodeURIComponent(counterpart)}` : ''}`,
                );
              }
            : undefined
        }
        onBack={() => router.push(`/group/${encodeURIComponent(currentGroupId)}`)}
        onOpenAnalytics={() =>
          router.push(`/group/${encodeURIComponent(currentGroupId)}/analytics`)
        }
        invitationUrl={canManage ? invitationUrl : undefined}
        invitationExpiresAt={canManage ? invitationExpiresAt : undefined}
        invitationExpiryMs={canManage ? invitationExpiryMs : undefined}
        onInvitationExpiryChange={setInvitationExpiryMs}
        invitationBusy={invitationBusy}
        invitationError={invitationError}
        invitationStatus={invitationStatus}
        onCreateInvitation={() => void createInvitation()}
        onRevokeInvitation={() => void revokeInvitation()}
        onShareInvitation={() => void shareInvitation()}
      />
    </div>
  );
}
