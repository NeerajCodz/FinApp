import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ArrowLeft, MoreHorizontal } from '@finapp/ui/icons/native';
import {
  INVITATION_LINK_DEFAULT_EXPIRY_MS,
  INVITATION_LINK_EXPIRY_OPTIONS,
  type InvitationLinkExpiryMs,
} from '../groupInvitationExpiry';
import {
  AlertDialog,
  Button,
  IconButton,
  Input,
  Label,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { formatMinor } from '../money';
import { shortDate, type BalanceMap, type OutstandingBalance } from '../groupSettle';
import { OutstandingBalanceDialog } from './GroupSettleParts';
import { space } from '../../tokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIconPicker } from './EntityIconPicker';
import {
  GroupAvatar,
  GroupMetadataFields,
  GroupTile,
  type GroupMetadataFieldsProps,
} from './GroupPrimitives';
import {
  GROUP_RETENTION_OPTIONS,
  useGroupEditViewModel,
  type GroupEditMember,
} from '../useGroupEditViewModel';

export type { GroupEditMember } from '../useGroupEditViewModel';
export type GroupEditScreenProps = GroupMetadataFieldsProps & {
  group?: {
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
  loading: boolean;
  membersLoading: boolean;
  loadError?: string;
  error?: string;
  successMessage?: string;
  saving: string | null;
  cloudGroupId: string;
  name: string;
  onNameChange: (value: string) => void;
  onSaveName: () => void;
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
  onChangeRole: (member: GroupEditMember, makeAdmin: boolean) => void;
  /** Owner only: hand the group to this member (you stay on as an admin). */
  onMakeOwner?: (member: GroupEditMember) => void;
  onRemoveMember: (member: GroupEditMember) => void;
  onRetry: () => void;
  onBack: () => void;
  onOpenAnalytics: () => void;
  onSaveDetails?: () => void;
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
  formerMembers?: readonly {
    id: string;
    name: string;
    avatarId?: string;
    leftAt: number;
  }[];
  meId?: string | null;
  /** Non-owners may leave the group. */
  canLeave?: boolean;
  onLeave?: () => void;
  /** Open balance blocking a leave/remove; renders the "Settle first" dialog. */
  balanceGuard?: { memberName: string; self: boolean; balance: OutstandingBalance } | null;
  onSettleFirst?: () => void;
  onDismissBalanceGuard?: () => void;
};

export function GroupEditScreen(p: GroupEditScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [openMember, setOpenMember] = useState<string | null>(null);
  const {
    search,
    setSearch,
    confirmRemove,
    setConfirmRemove,
    confirmLeave,
    setConfirmLeave,
    busy,
    balanceOf,
    filteredMembers,
  } = useGroupEditViewModel({
    members: p.members,
    balances: p.balances,
    saving: p.saving,
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.screen, { backgroundColor: tokens.background }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + space.sm,
            paddingBottom: insets.bottom + space.xxl,
            paddingLeft: insets.left + space.md,
            paddingRight: insets.right + space.md,
          },
        ]}
      >
        <View style={styles.row}>
          <IconButton
            label="Return to group"
            variant="ghost"
            onPress={p.onBack}
            style={styles.iconTarget}
          >
            <ArrowLeft size={20} color={tokens.foreground} />
          </IconButton>
          {p.group ? (
            <GroupTile icon={p.icon ?? p.group.icon} color={p.color ?? p.group.color} size={36} />
          ) : null}
          <View style={styles.identity}>
            <Typography variant="heading" accessibilityRole="header" numberOfLines={2}>
              {p.group?.name ?? 'Group settings'}
            </Typography>
            {p.group ? (
              <Typography variant="caption">
                {p.group.archived ? 'Archived · ' : ''}
                {p.group.currency} · {p.currentRole}
              </Typography>
            ) : null}
          </View>
        </View>
        {p.error ? (
          <Typography
            accessibilityRole="alert"
            variant="small"
            style={{ color: tokens.destructive }}
          >
            {p.error}
          </Typography>
        ) : null}
        {p.successMessage ? (
          <Typography
            accessibilityLiveRegion="polite"
            variant="small"
            style={{ color: tokens.primary }}
          >
            {p.successMessage}
          </Typography>
        ) : null}
        {p.loadError ? (
          <SettingsSection title="Group details unavailable">
            <Typography variant="small" accessibilityRole="alert">
              {p.loadError}
            </Typography>
            <Button variant="outline" onPress={p.onRetry} style={styles.start}>
              Retry
            </Button>
          </SettingsSection>
        ) : p.loading ? (
          <Typography variant="small" accessibilityLiveRegion="polite">
            {'Loading group details…'}
          </Typography>
        ) : !p.group ? (
          <SettingsSection title="Group unavailable">
            <Typography variant="small">This group is not saved on this device.</Typography>
          </SettingsSection>
        ) : (
          <>
            <SettingsSection title={`Members${p.membersLoading ? '' : ` (${p.members.length})`}`}>
              {p.canManage ? (
                <View style={styles.row}>
                  <Input
                    accessibilityLabel="Invite by username"
                    value={p.memberInput}
                    onChangeText={p.onMemberInputChange}
                    placeholder="Invite @username"
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!busy}
                    style={styles.input}
                  />
                  <Button
                    size="sm"
                    style={styles.target}
                    disabled={busy || !p.memberInput.trim()}
                    onPress={p.onAddMember}
                  >
                    {p.saving === 'member-add' ? 'Inviting…' : 'Invite'}
                  </Button>
                </View>
              ) : null}
              {p.members.length > 1 || search ? (
                <Input
                  accessibilityLabel="Search members"
                  placeholder="Search members"
                  value={search}
                  onChangeText={setSearch}
                  style={styles.compactInput}
                />
              ) : null}
              {p.membersLoading ? (
                <Typography variant="small" accessibilityLiveRegion="polite">
                  {'Loading membership…'}
                </Typography>
              ) : filteredMembers.length ? (
                <View>
                  {filteredMembers.map((member) => {
                    const owner =
                      member.role === 'owner' ||
                      p.group?.ownerId === String(member.userId ?? member.memberId ?? member.id);
                    const admin = member.role === 'admin';
                    const balance = balanceOf(member);
                    const canChangeMember = p.canManage && !owner;
                    const expanded = canChangeMember && openMember === member.id;
                    return (
                      <View
                        key={member.id}
                        style={[styles.member, { borderColor: tokens.borderSubtle }]}
                      >
                        <View style={styles.row}>
                          <GroupAvatar
                            name={member.name}
                            avatarId={member.avatarId}
                            avatarUrl={member.avatarUrl}
                            size={34}
                          />
                          <View style={styles.identity}>
                            <Typography variant="label">{member.name}</Typography>
                            {member.username ? (
                              <Typography variant="caption" numberOfLines={1}>
                                @{member.username.replace(/^@+/, '')}
                              </Typography>
                            ) : null}
                            <Typography
                              variant="caption"
                              style={owner || admin ? { color: tokens.primary } : undefined}
                            >
                              {owner ? 'Owner' : admin ? 'Admin' : 'Member'}
                            </Typography>
                          </View>
                          <View style={styles.memberStatus}>
                            {balance !== undefined && p.balanceCurrency ? (
                              <MemberBalance amount={balance} currency={p.balanceCurrency} />
                            ) : null}
                            {p.saving === member.id ? (
                              <Typography
                                variant="caption"
                                accessibilityLiveRegion="polite"
                                style={styles.amount}
                              >
                                {'Updating…'}
                              </Typography>
                            ) : null}
                          </View>
                          {canChangeMember ? (
                            <IconButton
                              label={`Manage ${member.name}`}
                              variant="ghost"
                              accessibilityState={{ expanded }}
                              onPress={() =>
                                setOpenMember((current) =>
                                  current === member.id ? null : member.id,
                                )
                              }
                              style={styles.iconTarget}
                            >
                              <MoreHorizontal
                                size={20}
                                color={expanded ? tokens.primary : tokens.foreground}
                              />
                            </IconButton>
                          ) : p.canManage ? (
                            <View style={styles.iconTarget} />
                          ) : null}
                        </View>
                        {expanded ? (
                          <View style={styles.wrap}>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              style={styles.target}
                              onPress={() => p.onChangeRole(member, !admin)}
                            >
                              {admin ? 'Demote to member' : 'Promote to admin'}
                            </Button>
                            {p.onMakeOwner ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                style={styles.target}
                                onPress={() => p.onMakeOwner?.(member)}
                              >
                                Make owner
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={busy}
                              style={styles.target}
                              onPress={() =>
                                balance ? p.onRemoveMember(member) : setConfirmRemove(member)
                              }
                            >
                              Remove
                            </Button>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : (
                <Typography variant="small">
                  {search.trim()
                    ? 'No matching members. Try another name or username.'
                    : 'Membership details appear after sync completes.'}
                </Typography>
              )}
              {p.formerMembers?.length ? (
                <View style={styles.stack}>
                  <Typography variant="label" accessibilityRole="header">
                    Former members
                  </Typography>
                  {p.formerMembers.map((former) => (
                    <View
                      key={former.id}
                      style={[styles.row, styles.formerRow, { borderColor: tokens.borderSubtle }]}
                    >
                      <GroupAvatar name={former.name} avatarId={former.avatarId} size={30} />
                      <Typography variant="small" style={styles.identity}>
                        {former.name}
                      </Typography>
                      <Typography variant="caption">Left {shortDate(former.leftAt)}</Typography>
                    </View>
                  ))}
                </View>
              ) : null}
            </SettingsSection>

            {p.canManage ? <InvitationSettings {...p} /> : null}

            <SettingsSection title="Group details">
              {p.canManage ? (
                <View>
                  <Label style={styles.fieldLabel}>Group name *</Label>
                  <Input
                    accessibilityLabel="Group name"
                    value={p.name}
                    onChangeText={p.onNameChange}
                    maxLength={80}
                    editable={!busy}
                  />
                </View>
              ) : null}
              <GroupMetadataFields {...p} disabled={!p.canManage || busy} />
              <Typography variant="caption">
                {p.canManage
                  ? 'The currency is fixed for existing split amounts.'
                  : 'Only owners and admins can change group details.'}
              </Typography>
              {p.canManage ? (
                <Button
                  disabled={busy || !p.name.trim()}
                  style={styles.start}
                  onPress={p.onSaveDetails ?? p.onSaveName}
                >
                  {p.saving === 'name' || p.saving === 'details'
                    ? 'Saving…'
                    : p.onSaveDetails
                      ? 'Save details'
                      : 'Save name'}
                </Button>
              ) : null}
            </SettingsSection>

            {p.canManage ? (
              <SettingsSection title="Appearance">
                <View style={styles.wrap}>
                  <EntityIconPicker
                    mode="phosphor"
                    value={p.icon}
                    onChange={p.onIconChange}
                    label="Group icon"
                  />
                  <EntityColorPicker
                    value={p.color}
                    onChange={p.onColorChange}
                    label="Group color"
                    disabled={busy}
                  />
                </View>
                {!p.cloudGroupId ? (
                  <Typography variant="caption">
                    Appearance changes require a connected cloud group.
                  </Typography>
                ) : null}
                <Button
                  variant="outline"
                  disabled={busy || !p.cloudGroupId || !p.color}
                  style={styles.start}
                  onPress={p.onSaveAppearance}
                >
                  {p.saving === 'appearance' ? 'Saving…' : 'Save appearance'}
                </Button>
              </SettingsSection>
            ) : null}

            <SettingsSection title="Chat retention">
              <Typography variant="caption">
                Expiry deletes existing and new chat messages, including bill images. It does not
                delete ledger expenses.
              </Typography>
              <View style={styles.wrap}>
                {GROUP_RETENTION_OPTIONS.map((option) => (
                  <Button
                    key={option.label}
                    size="sm"
                    variant={p.retention === option.value ? 'secondary' : 'outline'}
                    accessibilityState={{
                      selected: p.retention === option.value,
                      disabled: !p.canManage || busy,
                    }}
                    disabled={!p.canManage || busy}
                    style={styles.target}
                    onPress={() => p.onRetentionChange(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </View>
              {p.canManage ? (
                <>
                  <Typography variant="caption">Changes require an internet connection.</Typography>
                  <Button
                    disabled={busy || !p.cloudGroupId}
                    style={styles.start}
                    onPress={p.onSaveRetention}
                  >
                    {p.saving === 'retention' ? 'Saving…' : 'Save retention'}
                  </Button>
                </>
              ) : null}
            </SettingsSection>

            <Button variant="outline" onPress={p.onOpenAnalytics} style={styles.start}>
              View group analytics
            </Button>

            {p.canLeave && p.onLeave ? (
              <SettingsSection title="Leave group">
                <Typography variant="caption">
                  You can leave once your balance is zero. Your past expenses stay in the history.
                </Typography>
                <Button
                  variant="destructive"
                  disabled={busy}
                  style={styles.start}
                  onPress={() =>
                    p.meId && p.balances?.[p.meId] ? p.onLeave?.() : setConfirmLeave(true)
                  }
                >
                  {p.saving === 'leave' ? 'Leaving…' : 'Leave group'}
                </Button>
              </SettingsSection>
            ) : null}
          </>
        )}
      </ScrollView>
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
    </KeyboardAvoidingView>
  );
}

function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.section, { borderColor: tokens.borderSubtle }]}>
      <Typography variant="heading" accessibilityRole="header">
        {title}
      </Typography>
      {children}
    </View>
  );
}

function MemberBalance({ amount, currency }: { amount: bigint; currency: string }) {
  const { tokens } = useTheme();
  if (amount === 0n)
    return (
      <Typography variant="caption" style={styles.amount}>
        Settled up
      </Typography>
    );
  return (
    <>
      <Typography variant="caption" style={styles.amount}>
        {amount < 0n ? 'Owes' : 'Gets back'}
      </Typography>
      <Typography
        variant="label"
        style={[styles.amount, { color: amount < 0n ? tokens.expense : tokens.income }]}
      >
        {formatMinor(amount < 0n ? -amount : amount, currency)}
      </Typography>
    </>
  );
}

function InvitationSettings(p: GroupEditScreenProps) {
  const { tokens } = useTheme();
  const expiry = p.invitationExpiryMs ?? INVITATION_LINK_DEFAULT_EXPIRY_MS;
  const cannotManageLink = p.invitationBusy || !p.cloudGroupId;
  return (
    <SettingsSection title="Invitation link">
      <Typography variant="caption">
        Anyone with the link can join. Rotating or resetting it invalidates the old link.
      </Typography>
      <Label style={styles.fieldLabel}>New link lifetime</Label>
      <View style={styles.wrap}>
        {INVITATION_LINK_EXPIRY_OPTIONS.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={expiry === value ? 'secondary' : 'outline'}
            disabled={p.invitationBusy}
            accessibilityState={{ selected: expiry === value, disabled: p.invitationBusy }}
            onPress={() => p.onInvitationExpiryChange?.(value)}
            style={styles.target}
          >
            {label}
          </Button>
        ))}
      </View>
      {p.invitationUrl ? (
        <View style={styles.stack}>
          <Input
            accessibilityLabel="Invitation link"
            value={p.invitationUrl}
            editable={false}
            selectTextOnFocus
          />
          {p.invitationExpiresAt ? (
            <Typography variant="caption">
              Expires {new Date(p.invitationExpiresAt).toLocaleString()}
            </Typography>
          ) : null}
        </View>
      ) : null}
      {p.invitationStatus ? (
        <Typography accessibilityLiveRegion="polite" variant="caption">
          {p.invitationStatus}
        </Typography>
      ) : null}
      {p.invitationError ? (
        <Typography accessibilityRole="alert" variant="small" style={{ color: tokens.destructive }}>
          {p.invitationError}
        </Typography>
      ) : null}
      <View style={styles.wrap}>
        {p.invitationUrl ? (
          <Button
            variant="outline"
            size="sm"
            disabled={p.invitationBusy}
            onPress={p.onShareInvitation}
            style={styles.target}
          >
            Share link
          </Button>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          disabled={cannotManageLink}
          onPress={p.onRevokeInvitation}
          style={styles.target}
        >
          Reset link
        </Button>
        <Button
          size="sm"
          disabled={cannotManageLink}
          onPress={p.onCreateInvitation}
          style={styles.target}
        >
          {p.invitationBusy ? 'Working…' : p.invitationUrl ? 'Rotate link' : 'Generate link'}
        </Button>
      </View>
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 620, alignSelf: 'center', gap: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stack: { gap: space.xs },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  identity: { flex: 1, minWidth: 0, gap: space.xxs },
  input: { flex: 1, minWidth: 0, minHeight: 48 },
  compactInput: { minHeight: 48 },
  start: { alignSelf: 'flex-start' },
  target: { minHeight: 48, minWidth: 48 },
  iconTarget: { minHeight: 48, minWidth: 48 },
  fieldLabel: { marginBottom: space.xs },
  section: { gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md },
  member: { gap: space.xs, paddingVertical: space.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  memberStatus: { maxWidth: '45%', alignItems: 'flex-end', gap: space.xxs },
  amount: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  formerRow: {
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.xs,
  },
});
