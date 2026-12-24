import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { Bell, CalendarDays, Info, MagnifyingGlass, ShieldCheck } from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { Button, IconButton, Input, Sheet, Text, Typography, useTheme } from '@finapp/ui/native';
import { homeCopy } from '../copy';
import type { HomeAccountOption, HomeOtherCurrencyAccounts } from '../types';

const copy = homeCopy.header;

export function HomeHeader({
  accounts,
  selectedAccountId,
  search,
  dateLabel,
  currency,
  currencies,
  onCurrencyChange,
  otherCurrencyAccounts,
  onSearchChange,
  onAccountChange,
  onChooseDate,
  onOpenSync,
  syncLabel,
  syncIcon,
  notificationCount = 0,
  onOpenNotifications,
}: {
  accounts: readonly HomeAccountOption[];
  selectedAccountId: string;
  search: string;
  dateLabel: string;
  currency: string;
  currencies?: readonly string[];
  onCurrencyChange?: (currency: string) => void;
  otherCurrencyAccounts?: readonly HomeOtherCurrencyAccounts[];
  onSearchChange: (value: string) => void;
  onAccountChange: (id: string) => void;
  onChooseDate: () => void;
  onOpenSync?: () => void;
  syncLabel?: string;
  syncIcon?: React.ReactNode;
  notificationCount?: number;
  onOpenNotifications?: () => void;
}) {
  const { tokens } = useTheme();
  const [accountOpen, setAccountOpen] = useState(false);
  const selectedAccount = accounts.find((account) => account.id === selectedAccountId);
  const showCurrencySwitcher = Boolean(currencies && currencies.length > 1 && onCurrencyChange);
  const showCurrencyNotice = Boolean(
    otherCurrencyAccounts && otherCurrencyAccounts.length > 0 && onCurrencyChange,
  );
  const allAccountsLabel = showCurrencySwitcher
    ? copy.allAccountsInCurrency(currency)
    : copy.allAccounts;
  // Web `.finance-home-filter`: 40px, 12px radius, hairline border on the panel colour.
  const filterStyle = {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: tokens.card,
  } as const;
  const filterText = { flexShrink: 1, fontSize: 13, lineHeight: 18 } as const;
  return (
    <View style={{ gap: 13 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Text
            style={{
              color: tokens.foregroundSubtle,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 10,
              lineHeight: 14,
              letterSpacing: 1.3,
            }}
          >
            {copy.eyebrow}
          </Text>
          <Typography variant="title" style={{ fontSize: 28, lineHeight: 32 }}>
            {copy.title}
          </Typography>
          <Typography variant="small">{copy.subtitle}</Typography>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {!!onOpenNotifications && (
            <View>
              <IconButton
                label={
                  notificationCount > 0
                    ? `Notifications, ${notificationCount} unread`
                    : 'Notifications'
                }
                variant="outline"
                onPress={onOpenNotifications}
              >
                <Bell
                  size={18}
                  color={notificationCount > 0 ? tokens.primary : tokens.foregroundMuted}
                />
              </IconButton>
              {notificationCount > 0 ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    right: -6,
                    top: -6,
                    minWidth: 20,
                    height: 20,
                    paddingHorizontal: 5,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: tokens.primary,
                  }}
                >
                  <Text
                    style={{
                      color: tokens.primaryForeground,
                      fontFamily: 'SpaceGrotesk_600SemiBold',
                      fontSize: 11,
                      lineHeight: 14,
                    }}
                  >
                    {notificationCount > 99 ? '99+' : notificationCount}
                  </Text>
                </View>
              ) : null}
            </View>
          )}
          {!!onOpenSync && (
            <IconButton label={syncLabel ?? copy.syncLabel} variant="outline" onPress={onOpenSync}>
              {syncIcon ?? <ShieldCheck size={18} color={tokens.foregroundMuted} />}
            </IconButton>
          )}
        </View>
      </View>
      {showCurrencySwitcher ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ alignItems: 'center' }}
        >
          <View
            accessibilityLabel={copy.currencySwitcherLabel}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: 3,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: tokens.border,
              backgroundColor: tokens.card,
              gap: 2,
            }}
          >
            {currencies!.map((code) => {
              const active = code === currency;
              return (
                <Pressable
                  key={code}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => onCurrencyChange!(code)}
                  style={{
                    minHeight: 32,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? tokens.primary : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: active ? 'Manrope_600SemiBold' : 'Manrope_500Medium',
                      fontSize: 13,
                      lineHeight: 18,
                      color: active ? tokens.primaryForeground : tokens.foregroundMuted,
                    }}
                  >
                    {code}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Spending period, ${dateLabel}`}
          onPress={onChooseDate}
          style={({ pressed }) => ({
            ...filterStyle,
            borderColor: pressed ? tokens.primary : tokens.border,
          })}
        >
          <CalendarDays size={16} color={tokens.foreground} />
          <Text numberOfLines={1} style={[filterText, { color: tokens.foreground }]}>
            {dateLabel}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${copy.accountFilterLabel}, ${selectedAccount?.name ?? allAccountsLabel}`}
          onPress={() => setAccountOpen(true)}
          style={({ pressed }) => ({
            ...filterStyle,
            borderColor: pressed ? tokens.primary : tokens.border,
          })}
        >
          <Text numberOfLines={1} style={[filterText, { flex: 1, color: tokens.foreground }]}>
            {selectedAccount?.name ?? allAccountsLabel}
          </Text>
          <ChevronDown size={14} color={tokens.foregroundMuted} />
        </Pressable>
      </View>
      <View style={{ justifyContent: 'center' }}>
        <Input
          accessibilityLabel={copy.searchLabel}
          placeholder={copy.searchPlaceholder}
          value={search}
          onChangeText={onSearchChange}
          returnKeyType="search"
          style={{ height: 40, minHeight: 40, borderRadius: 12, paddingLeft: 36, fontSize: 13 }}
        />
        <View pointerEvents="none" style={{ position: 'absolute', left: 12 }}>
          <MagnifyingGlass size={16} color={tokens.foregroundMuted} />
        </View>
      </View>
      {showCurrencyNotice ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            paddingHorizontal: 14,
            paddingVertical: 11,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            backgroundColor: tokens.card,
          }}
        >
          <View
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 180 }}
          >
            <Info size={16} color={tokens.foregroundMuted} />
            <Text style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 13, lineHeight: 18 }}>
              {copy.currencyNotice(currency, otherCurrencyAccounts!)}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {otherCurrencyAccounts!.map((group) => (
              <Pressable
                key={group.currency}
                accessibilityRole="button"
                onPress={() => onCurrencyChange!(group.currency)}
                hitSlop={6}
              >
                <Text
                  style={{
                    color: tokens.primary,
                    fontFamily: 'Manrope_600SemiBold',
                    fontSize: 13,
                    lineHeight: 18,
                  }}
                >
                  {copy.switchToCurrency(group.currency)}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      <Sheet
        visible={accountOpen}
        onClose={() => setAccountOpen(false)}
        title={copy.accountFilterLabel}
      >
        <View style={{ gap: 6 }}>
          <Button
            variant={selectedAccountId ? 'ghost' : 'primary'}
            onPress={() => {
              onAccountChange('');
              setAccountOpen(false);
            }}
            style={{ justifyContent: 'flex-start' }}
          >
            {allAccountsLabel}
          </Button>
          {accounts.map((account) => (
            <Button
              key={account.id}
              variant={account.id === selectedAccountId ? 'primary' : 'ghost'}
              onPress={() => {
                onAccountChange(account.id);
                setAccountOpen(false);
              }}
              style={{ justifyContent: 'flex-start' }}
            >
              {account.name}
            </Button>
          ))}
        </View>
      </Sheet>
    </View>
  );
}
