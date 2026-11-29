import React, { useState } from 'react';
import { View } from 'react-native';
import { Bell, CalendarDays, MagnifyingGlass, ShieldCheck } from '@finapp/ui/icons/native';
import { Button, IconButton, Input, Sheet, Text, Typography, useTheme } from '@finapp/ui/native';
import { homeCopy } from '../copy';
import type { HomeAccountOption } from '../types';

const copy = homeCopy.header;

export function HomeHeader({
  accounts,
  selectedAccountId,
  search,
  dateLabel,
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
      <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
        <Button
          variant="outline"
          size="sm"
          onPress={onChooseDate}
          accessibilityLabel={`Spending period, ${dateLabel}`}
          style={{ flex: 1, justifyContent: 'flex-start', paddingHorizontal: 10 }}
        >
          <CalendarDays size={15} color={tokens.foregroundMuted} style={{ marginRight: 6 }} />
          {dateLabel}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onPress={() => setAccountOpen(true)}
          accessibilityLabel={`${copy.accountFilterLabel}, ${selectedAccount?.name ?? copy.allAccounts}`}
          style={{ flex: 1, justifyContent: 'flex-start', paddingHorizontal: 10 }}
        >
          {selectedAccount?.name ?? copy.allAccounts}
        </Button>
      </View>
      <View style={{ justifyContent: 'center' }}>
        <Input
          accessibilityLabel={copy.searchLabel}
          placeholder={copy.searchPlaceholder}
          value={search}
          onChangeText={onSearchChange}
          returnKeyType="search"
          style={{ minHeight: 44, paddingLeft: 40 }}
        />
        <View pointerEvents="none" style={{ position: 'absolute', left: 14 }}>
          <MagnifyingGlass size={16} color={tokens.foregroundMuted} />
        </View>
      </View>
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
            {copy.allAccounts}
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
