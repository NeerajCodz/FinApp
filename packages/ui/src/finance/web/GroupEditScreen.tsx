'use client';
import React from 'react';
import {
  INVITATION_LINK_DEFAULT_EXPIRY_MS,
  INVITATION_LINK_EXPIRY_OPTIONS,
  type InvitationLinkExpiryMs,
} from '../groupInvitationExpiry';
import { AlertDialog, Button, Input } from '@finapp/ui/web';
import { formatMinor } from '../money';
import { shortDate, type BalanceMap, type OutstandingBalance } from '../groupSettle';
import { OutstandingBalanceDialog, settleStyles } from './GroupSettleParts';
import { Plus, ChartBar } from '@phosphor-icons/react';
import { EntityColorPicker } from './EntityColorPicker';
import { FinanceEmptyState } from './FinanceEmptyState';
import { EntityIconPicker } from './EntityIconPicker';
import { GroupPage, Crumb, Tile, PersonAvatar, s } from './GroupUI';
import { useGroupEditViewModel, type GroupEditMember } from '../useGroupEditViewModel';

export type { GroupEditMember } from '../useGroupEditViewModel';
export type GroupEditScreenProps = {
  group: {
    id: string;
    name: string;
    currency: string;
    ownerId?: string;
    archived: boolean;
    icon?: string;
    color?: string;
  };
  members: readonly GroupEditMember[];
  currentRole: string;
  canManage: boolean;
  membersLoading: boolean;
  remoteLoaded: boolean;
  error?: string;
  successMessage?: string;
  saving: string;
  cloudGroupId: string;
  name: string;
  onNameChange: (value: string) => void;
  onSaveName: (event: React.FormEvent<HTMLFormElement>) => void;
  icon?: string;
  onIconChange: (value?: string) => void;
  color?: string;
  onColorChange: (value?: string) => void;
  onSaveAppearance: () => void;
  retention: number | null;
  onRetentionChange: (value: number | null) => void;
  onSaveRetention: () => void;
  memberInput: string;
  onMemberInputChange: (value: string) => void;
  onAddMember: () => void;
  onChangeRole: (member: GroupEditMember, role: 'admin' | 'member') => void;
  /** Owner only: hand the group to this member (you stay on as an admin). */
  onMakeOwner?: (member: GroupEditMember) => void;
  onRemoveMember: (member: GroupEditMember) => void;
  onBack: () => void;
  onOpenAnalytics: () => void;
  invitationUrl?: string;
  invitationExpiresAt?: number;
  invitationExpiryMs?: InvitationLinkExpiryMs;
  onInvitationExpiryChange?: (value: InvitationLinkExpiryMs) => void;
  invitationBusy?: boolean;
  invitationError?: string;
  invitationStatus?: string;
  onCreateInvitation?: () => void;
  onRevokeInvitation?: () => void;
  onShareInvitation?: () => void;
  /** Local all-time balances, shown beside members and used to guard leave/remove. */
  balances?: BalanceMap | null;
  balanceCurrency?: string;
  meId?: string | null;
  formerMembers?: readonly { id: string; name: string; avatarId?: string; leftAt: number }[];
  /** Non-owners may leave the group. */
  canLeave?: boolean;
  onLeave?: () => void;
  /** Report this group to Finapp moderators. */
  onReport?: () => void;
  /** Open balance blocking a leave/remove; renders the "Settle first" dialog. */
  balanceGuard?: { memberName: string; self: boolean; balance: OutstandingBalance } | null;
  onSettleFirst?: () => void;
  onDismissBalanceGuard?: () => void;
};
export function GroupEditScreen(p: GroupEditScreenProps) {
  const {
    search,
    setSearch,
    confirmRemove,
    setConfirmRemove,
    confirmLeave,
    setConfirmLeave,
    balanceOf,
    filteredMembers: members,
  } = useGroupEditViewModel({
    members: p.members,
    balances: p.balances,
    saving: p.saving,
  });
  const icon = p.icon ?? p.group.icon;
  const color = p.color ?? p.group.color;
  const name = p.group.name.trim() || 'Group';
  const isOwner = !!p.meId && p.meId === p.group.ownerId;
  return (
    <GroupPage>
      <Crumb onBack={p.onBack} current="Settings" />
      <header className={s.workspaceHeader}>
        <div className={s.groupHeading}>
          <Tile icon={icon} color={color} size={48} />
          <div>
            <h1>Group settings</h1>
            <p className={s.muted}>
              {name} · {p.group.archived ? 'Archived' : 'Active'}
            </p>
          </div>
        </div>
        <Button variant="outline" onPress={p.onBack}>
          Back to group
        </Button>
      </header>
      {p.error && (
        <p className={s.error} role="alert">
          {p.error}
        </p>
      )}
      <div className={s.settingsLayout}>
        <div className={s.workspaceStack}>
          {p.successMessage && (
            <p role="status" className={s.muted}>
              {p.successMessage}
            </p>
          )}
          <section className={s.ledgerSection}>
            <div className={s.sectionHead}>
              <h2>Group details</h2>
              <span className={s.roleBadge}>Your role: {p.currentRole}</span>
            </div>
            <form className={s.ledgerSection} onSubmit={p.onSaveName}>
              <div className={s.formFields}>
                <label className={s.field}>
                  <span>Group name *</span>
                  <Input
                    value={p.name}
                    onChangeText={p.onNameChange}
                    required
                    maxLength={80}
                    disabled={!p.canManage}
                  />
                </label>
                <div className={s.field}>
                  <span>Currency</span>
                  <strong>{p.group.currency}</strong>
                  <p className={s.muted}>Fixed to preserve existing splits.</p>
                </div>
              </div>
              {p.canManage && (
                <div className={s.actions}>
                  <Button size="sm" type="submit" disabled={!!p.saving}>
                    {p.saving === 'name' ? 'Saving…' : 'Save name'}
                  </Button>
                </div>
              )}
            </form>
            {p.canManage && (
              <div className={s.groupAppearance}>
                <Tile icon={icon} color={color} size={52} />
                <div className={s.ledgerCopy}>
                  <strong>Group appearance</strong>
                  <div className={s.actions}>
                    <EntityIconPicker
                      mode="phosphor"
                      value={p.icon}
                      onChange={p.onIconChange}
                      label="Change group icon"
                    />
                    <EntityColorPicker
                      value={p.color}
                      onChange={p.onColorChange}
                      label="Group color"
                    />
                    <Button
                      size="sm"
                      disabled={!!p.saving || !p.cloudGroupId || !p.color}
                      onPress={p.onSaveAppearance}
                    >
                      {p.saving === 'appearance' ? 'Saving…' : 'Save appearance'}
                    </Button>
                  </div>
                </div>
              </div>
            )}
            <p className={s.muted}>
              Name changes save locally. Appearance and membership changes require a connection.
            </p>
          </section>
          <section className={s.ledgerSection}>
            <div className={s.sectionHead}>
              <div>
                <h2>Members ({p.members.length})</h2>
                <p className={s.muted}>
                  {p.canManage
                    ? 'Manage membership and roles.'
                    : 'People with access to this group.'}
                </p>
              </div>
              <Input
                aria-label="Search members"
                placeholder="Search members…"
                value={search}
                onChangeText={setSearch}
              />
            </div>
            {p.canManage && (
              <div className={s.formInline}>
                <Input
                  aria-label="Add member username"
                  value={p.memberInput}
                  onChangeText={p.onMemberInputChange}
                  placeholder="@username"
                  autoComplete="off"
                />
                <Button disabled={!!p.saving || !p.memberInput.trim()} onPress={p.onAddMember}>
                  <Plus size={17} />
                  {p.saving === 'member-add' ? 'Adding…' : 'Invite member'}
                </Button>
              </div>
            )}
            {p.membersLoading && !p.remoteLoaded ? (
              <p role="status" className={s.muted}>
                Loading saved membership…
              </p>
            ) : members.length ? (
              <ul className={s.ledgerList} aria-label="Group members">
                {members.map((member) => {
                  const owner =
                    member.role === 'owner' ||
                    p.group.ownerId === String(member.userId ?? member.memberId ?? member.id);
                  const admin = member.role === 'admin';
                  const role = owner ? 'Owner' : admin ? 'Admin' : 'Member';
                  const memberName = member.name.trim() || 'Member';
                  const balance = balanceOf(member);
                  return (
                    <li key={member.id} className={s.memberRow}>
                      <div className={s.member}>
                        <PersonAvatar
                          name={memberName}
                          url={member.avatarUrl}
                          avatarId={member.avatarId}
                          size={36}
                        />
                        <div className={s.ledgerCopy}>
                          <strong>{memberName}</strong>
                          <span className={`${s.roleBadge} ${owner || admin ? s.admin : ''}`}>
                            {role}
                          </span>
                        </div>
                      </div>
                      <div className={s.ledgerAmount}>
                        {balance === undefined || !p.balanceCurrency ? (
                          <small>Balance unavailable</small>
                        ) : balance === 0n ? (
                          <small>Settled up</small>
                        ) : (
                          <>
                            <strong className={balance > 0n ? s.positive : s.negative}>
                              {formatMinor(balance < 0n ? -balance : balance, p.balanceCurrency)}
                            </strong>
                            <small>{balance > 0n ? 'Gets back' : 'Owes'}</small>
                          </>
                        )}
                      </div>
                      {p.canManage && !owner && (
                        <div
                          className={s.memberActions}
                          role="group"
                          aria-label={`Manage ${memberName}`}
                        >
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!!p.saving}
                            onPress={() => p.onChangeRole(member, admin ? 'member' : 'admin')}
                          >
                            {p.saving === member.id
                              ? 'Working…'
                              : admin
                                ? 'Make member'
                                : 'Make admin'}
                          </Button>
                          {p.onMakeOwner && isOwner && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!!p.saving}
                              onPress={() => p.onMakeOwner?.(member)}
                            >
                              Make owner
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!!p.saving}
                            onPress={() =>
                              balance ? p.onRemoveMember(member) : setConfirmRemove(member)
                            }
                          >
                            {p.saving === member.id ? 'Removing…' : 'Remove'}
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : p.members.length ? (
              <FinanceEmptyState
                kind="search"
                compact
                title="No members match this search"
                description="Try another name or username."
              />
            ) : (
              <p className={s.muted}>Member details will appear after the initial sync.</p>
            )}
            {!!p.formerMembers?.length && (
              <>
                <h3>Former members</h3>
                <ul className={s.ledgerList}>
                  {p.formerMembers.map((former) => (
                    <li key={former.id} className={s.ledgerEntry}>
                      <PersonAvatar name={former.name} avatarId={former.avatarId} size={28} />
                      <strong>{former.name || 'Member'}</strong>
                      <small className={s.ledgerAmount}>Left {shortDate(former.leftAt)}</small>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
        <aside className={s.workspaceStack}>
          {p.canManage && (
            <section className={s.ledgerSection}>
              <h2>Public invites</h2>
              <p className={s.muted}>
                Anyone with an active link can join. Rotating or resetting the link revokes the
                previous one.
              </p>
              <div className={s.field}>
                <span>Link lifetime</span>
                <div className={s.actions} role="group" aria-label="Invitation link lifetime">
                  {INVITATION_LINK_EXPIRY_OPTIONS.map(({ value, label }) => {
                    const selected =
                      (p.invitationExpiryMs ?? INVITATION_LINK_DEFAULT_EXPIRY_MS) === value;
                    return (
                      <Button
                        key={value}
                        size="sm"
                        variant={selected ? 'secondary' : 'outline'}
                        aria-pressed={selected}
                        disabled={p.invitationBusy}
                        onPress={() => p.onInvitationExpiryChange?.(value)}
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
              </div>
              {p.invitationUrl && (
                <label className={s.field}>
                  <span>
                    Invitation link
                    {p.invitationExpiresAt
                      ? ` · Expires ${new Date(p.invitationExpiresAt).toLocaleString()}`
                      : ''}
                  </span>
                  <Input
                    value={p.invitationUrl}
                    readOnly
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </label>
              )}
              {p.invitationStatus && (
                <p role="status" className={s.muted}>
                  {p.invitationStatus}
                </p>
              )}
              {p.invitationError && (
                <p role="alert" className={s.error}>
                  {p.invitationError}
                </p>
              )}
              <div className={s.actions}>
                <Button
                  disabled={p.invitationBusy || !p.cloudGroupId}
                  onPress={p.onCreateInvitation}
                >
                  {p.invitationBusy
                    ? 'Working…'
                    : p.invitationUrl
                      ? 'Rotate link'
                      : 'Generate new link'}
                </Button>
                {p.invitationUrl && (
                  <Button
                    variant="outline"
                    disabled={p.invitationBusy}
                    onPress={p.onShareInvitation}
                  >
                    Share / copy link
                  </Button>
                )}
                <Button
                  variant="ghost"
                  disabled={p.invitationBusy || !p.cloudGroupId}
                  onPress={p.onRevokeInvitation}
                >
                  Reset link
                </Button>
              </div>
            </section>
          )}
          <section className={s.ledgerSection}>
            <h2>Chat & message retention</h2>
            <p className={s.muted}>
              Expired messages, including receipt images, are deleted. Retention changes require an
              internet connection.
            </p>
            <div className={s.stack}>
              <label className={s.field}>
                <span>Disappearing messages</span>
                <select
                  aria-label="Disappearing message retention"
                  value={p.retention === null ? '' : String(p.retention)}
                  disabled={!p.canManage}
                  onChange={(e) =>
                    p.onRetentionChange(
                      e.currentTarget.value ? Number(e.currentTarget.value) : null,
                    )
                  }
                >
                  <option value="">Never</option>
                  <option value="86400000">1 day</option>
                  <option value="604800000">7 days</option>
                  <option value="2592000000">30 days</option>
                </select>
              </label>
              {p.canManage && (
                <div className={s.actions}>
                  <Button disabled={!!p.saving || !p.cloudGroupId} onPress={p.onSaveRetention}>
                    {p.saving === 'retention' ? 'Saving…' : 'Save retention'}
                  </Button>
                </div>
              )}
            </div>
          </section>
          <section className={s.ledgerSection}>
            <h2>Roles & access</h2>
            <p className={s.muted}>
              Owners and admins manage people and roles. Members can record expenses and payments,
              and use chat after the group syncs.
            </p>
            <div className={s.actions}>
              <Button variant="outline" onPress={p.onOpenAnalytics}>
                <ChartBar size={18} aria-hidden="true" /> Group analytics
              </Button>
              {p.onReport ? (
                <Button variant="ghost" onPress={p.onReport}>
                  Report group
                </Button>
              ) : null}
            </div>
          </section>
          {p.canLeave && p.onLeave && (
            <section className={settleStyles.danger}>
              <h3 style={{ margin: 0 }}>Leave group</h3>
              <p className={s.muted}>
                You can leave once your balance in this group is zero. Your past expenses stay in
                the history.
              </p>
              <Button
                variant="destructive"
                disabled={!!p.saving}
                onPress={() =>
                  p.meId && p.balances?.[p.meId] ? p.onLeave?.() : setConfirmLeave(true)
                }
              >
                {p.saving === 'leave' ? 'Leaving…' : 'Leave group'}
              </Button>
            </section>
          )}
        </aside>
      </div>
      <AlertDialog
        visible={!!confirmRemove}
        onClose={() => setConfirmRemove(null)}
        title={`Remove ${confirmRemove?.name ?? 'member'}?`}
        description="They lose access to the group. Their past expenses and payments stay in the history."
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (confirmRemove) p.onRemoveMember(confirmRemove);
        }}
      />
      <AlertDialog
        visible={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title="Leave this group?"
        description="You will lose access to its expenses and chat. An admin can invite you again."
        confirmLabel="Leave"
        destructive
        onConfirm={() => p.onLeave?.()}
      />
      <OutstandingBalanceDialog
        visible={!!p.balanceGuard}
        memberName={p.balanceGuard?.memberName ?? ''}
        self={p.balanceGuard?.self ?? false}
        balance={p.balanceGuard?.balance ?? null}
        onClose={() => p.onDismissBalanceGuard?.()}
        onSettleFirst={p.onSettleFirst}
      />
    </GroupPage>
  );
}
