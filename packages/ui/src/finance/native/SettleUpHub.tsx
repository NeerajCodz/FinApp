import React from 'react';
import { ScrollView, View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  IconButton,
  IconTile,
  ListSkeleton,
  Text,
  Typography,
  useTheme,
} from '@finapp/ui/native';
import { ArrowLeft, Check, Plus, Wallet } from '@finapp/ui/icons/native';
import { layoutTokens, space, withAlpha } from '../../tokens';
import { formatMinor } from '../money';
import { transferWith } from '../groupSettle';
import { useSettleUpHubViewModel, type SettleUpHubProps } from '../useSettleUpHubViewModel';
import { GroupAvatar, GroupTile } from './GroupPrimitives';
import {
  IllustratedState,
  NetPositionHero,
  SectionTitle,
  SettleCard,
  SettleSuccess,
  SuggestedTransfers,
} from './GroupSettleParts';
import { QuickAccountSheet } from './QuickAccountSheet';
import { SettlementEditor } from './SettlementEditor';

export type { SettleUpHubProps } from '../useSettleUpHubViewModel';

export function SettleUpHub(p: SettleUpHubProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [accountSheetOpen, setAccountSheetOpen] = React.useState(false);
  const {
    plan,
    selected,
    nameOf,
    selectedGroup,
    activePeople,
    allMine,
    blocked,
    setChosenMemberId,
    selectGroup,
  } = useSettleUpHubViewModel(p);
  const canAddAccount = Boolean(p.onCreateAccount) && !p.accounts.length;
  return (
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={{
          paddingHorizontal: layoutTokens.screenX,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 32,
          gap: space.xl,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconButton label="Go back" variant="ghost" onPress={p.onBack}>
            <ArrowLeft size={21} color={tokens.foreground} />
          </IconButton>
          <Typography variant="title">Settle up</Typography>
        </View>
        {p.success ? (
          <SettleSuccess
            title={p.success.title}
            description={p.success.description}
            onDone={p.onDone}
            onAnother={p.onAnother}
          />
        ) : (
          <>
            {p.groups.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: space.sm }}
              >
                {p.groups.map((group) => {
                  const active = group.id === p.selectedGroupId;
                  return (
                    <Pressable
                      key={group.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Select ${group.name}`}
                      onPress={() => selectGroup(group.id)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: space.sm,
                        paddingVertical: space.sm,
                        paddingLeft: space.sm,
                        paddingRight: space.md,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? tokens.settlement : tokens.borderSubtle,
                        backgroundColor: active ? withAlpha(tokens.settlement, 0.1) : tokens.card,
                      }}
                    >
                      <GroupTile icon={group.icon} color={group.color} size={28} />
                      <Typography variant="label">{group.name}</Typography>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {p.status === 'no-group' ? (
              <IllustratedState
                scene="group"
                title={p.groups.length ? 'Pick a group' : 'No groups yet'}
                description={
                  p.statusMessage ??
                  (p.groups.length
                    ? 'Choose the group you want to settle up in.'
                    : 'Create or join a group to split and settle expenses.')
                }
              />
            ) : p.status === 'loading' ? (
              <SettleCard>
                <ListSkeleton rows={3} />
              </SettleCard>
            ) : p.status === 'unavailable' || !plan ? (
              <IllustratedState
                scene="offline"
                title="Balances unavailable"
                description={
                  p.statusMessage ??
                  'The full group ledger could not be loaded, so no partial balance is shown.'
                }
                action={
                  p.onRetry ? (
                    <Button variant="outline" onPress={p.onRetry}>
                      Retry
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <NetPositionHero
                  balanceMinor={plan.myBalanceMinor}
                  currency={p.currency}
                  title={selectedGroup?.name}
                  people={activePeople}
                >
                  {allMine.length > 0 && (
                    <Button
                      disabled={blocked}
                      onPress={() => p.onRecord(allMine)}
                      accessibilityLabel={
                        plan.direction === 'pay' ? 'Settle all I owe' : 'Mark all as received'
                      }
                    >
                      {plan.direction === 'pay'
                        ? `Settle all mine · ${formatMinor(plan.totalSuggestedMinor, p.currency)}`
                        : `Mark all received · ${formatMinor(plan.totalSuggestedMinor, p.currency)}`}
                    </Button>
                  )}
                </NetPositionHero>
                {plan.direction === 'settled' ? (
                  <IllustratedState
                    scene="allSettled"
                    title="You’re all square"
                    description={
                      plan.transfers.length
                        ? 'You have nothing to settle. Others in the group still have open balances.'
                        : 'Everyone in this group is settled up.'
                    }
                  />
                ) : (
                  <SettleCard tone={plan.direction === 'pay' ? 'expense' : 'income'}>
                    <SectionTitle
                      title={plan.direction === 'pay' ? 'You owe' : 'Owed to you'}
                      caption="Tap a person to record a full or partial payment."
                    />
                    {plan.counterparts.map((item) => {
                      const active = selected?.userId === item.userId;
                      const person = p.people.find((entry) => entry.id === item.userId);
                      const tone = item.direction === 'pay' ? tokens.expense : tokens.income;
                      return (
                        <Pressable
                          key={item.userId}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={`Settle with ${nameOf(item.userId)}`}
                          onPress={() => setChosenMemberId(item.userId)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: space.md,
                            padding: space.md,
                            borderRadius: layoutTokens.radiusControl,
                            borderWidth: 1,
                            borderColor: active ? tone : tokens.borderSubtle,
                            backgroundColor: active ? withAlpha(tone, 0.1) : tokens.card,
                          }}
                        >
                          <GroupAvatar
                            name={nameOf(item.userId)}
                            avatarUrl={person?.avatarUrl}
                            avatarId={person?.avatarId}
                            size={40}
                          />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Typography variant="label" numberOfLines={1}>
                              {nameOf(item.userId)}
                            </Typography>
                            <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                              {item.suggestedMinor > 0n
                                ? `Suggested ${formatMinor(item.suggestedMinor, p.currency)}`
                                : `Up to ${formatMinor(item.maxAmountMinor, p.currency)}`}
                            </Typography>
                          </View>
                          <Text
                            style={{
                              color: tone,
                              fontFamily: 'SpaceGrotesk_600SemiBold',
                              fontSize: 15,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatMinor(item.maxAmountMinor, p.currency)}
                          </Text>
                          {active ? <Check size={18} color={tone} /> : null}
                        </Pressable>
                      );
                    })}
                  </SettleCard>
                )}
                {plan.transfers.length > 0 && (
                  <View style={{ gap: space.md }}>
                    <SectionTitle
                      title="Suggested transfers"
                      caption="The fewest payments that settle the whole group."
                    />
                    <SuggestedTransfers
                      transfers={plan.transfers}
                      currency={p.currency}
                      people={p.people}
                      meId={p.meId}
                      busy={blocked}
                      onSettle={(transfer) => p.onRecord([transfer])}
                    />
                  </View>
                )}
                {plan.direction !== 'settled' && (
                  <View style={{ gap: space.sm }}>
                    <Typography variant="label">RECORD IN ACCOUNT · {p.currency}</Typography>
                    {p.accounts.length > 0 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                        {p.accounts.map((account) => {
                          const active = account.id === p.selectedAccountId;
                          return (
                            <Pressable
                              key={account.id}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: active }}
                              accessibilityLabel={`Select account ${account.name}`}
                              onPress={() => p.onSelectAccount(account.id)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: space.sm,
                                padding: space.sm,
                                paddingRight: space.md,
                                borderRadius: layoutTokens.radiusControl,
                                borderWidth: 1,
                                borderColor: active ? tokens.primary : tokens.borderSubtle,
                                backgroundColor: active
                                  ? withAlpha(tokens.primary, 0.08)
                                  : tokens.card,
                              }}
                            >
                              <IconTile tone={active ? 'accent' : 'neutral'} size={28}>
                                <Wallet
                                  size={15}
                                  color={active ? tokens.primary : tokens.foregroundMuted}
                                />
                              </IconTile>
                              <Typography variant="small">{account.name}</Typography>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : p.onCreateAccount ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Add ${p.currency} account`}
                        onPress={() => setAccountSheetOpen(true)}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: space.sm,
                          minHeight: 48,
                          paddingHorizontal: space.md,
                          paddingVertical: space.md,
                          borderRadius: layoutTokens.radiusControl,
                          borderWidth: 1,
                          borderColor: tokens.borderSubtle,
                          backgroundColor: pressed ? tokens.surfaceRaised : tokens.card,
                        })}
                      >
                        <Plus size={16} color={tokens.foreground} />
                        <Typography variant="label">Add {p.currency} account</Typography>
                      </Pressable>
                    ) : null}
                    <Typography variant="caption" style={{ color: tokens.foregroundMuted }}>
                      For your records only. No money moves from this account.
                    </Typography>
                  </View>
                )}
                {selected && p.meId && (
                  <SettleCard>
                    <SettlementEditor
                      key={`${p.selectedGroupId ?? ''}:${selected.userId}`}
                      memberName={nameOf(selected.userId)}
                      currency={p.currency}
                      direction={selected.direction}
                      maxAmountMinor={selected.maxAmountMinor}
                      suggestedMinor={selected.suggestedMinor}
                      disabledReason={p.blockedReason}
                      blockedAction={
                        canAddAccount ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onPress={() => setAccountSheetOpen(true)}
                          >
                            Add {p.currency} account
                          </Button>
                        ) : undefined
                      }
                      saving={p.saving}
                      error={p.error}
                      onSave={(amountMinor, note) =>
                        p.onRecord(
                          [transferWith(p.meId!, selected.userId, selected.direction, amountMinor)],
                          note,
                        )
                      }
                    />
                  </SettleCard>
                )}
                {!selected && (!!p.blockedReason || !!p.error) && (
                  <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
                    <Typography
                      accessibilityRole="alert"
                      variant="small"
                      style={{ color: p.error ? tokens.destructive : tokens.foregroundMuted }}
                    >
                      {p.error ?? p.blockedReason}
                    </Typography>
                    {!p.error && canAddAccount ? (
                      <Button size="sm" variant="outline" onPress={() => setAccountSheetOpen(true)}>
                        Add {p.currency} account
                      </Button>
                    ) : null}
                  </View>
                )}
              </>
            )}
          </>
        )}
      </ScrollView>
      {p.onCreateAccount ? (
        <QuickAccountSheet
          visible={accountSheetOpen}
          currency={p.currency}
          onClose={() => setAccountSheetOpen(false)}
          onCreateAccount={p.onCreateAccount}
          onCreated={(accountId) => p.onSelectAccount(accountId)}
        />
      ) : null}
    </>
  );
}
