import React from 'react';
import { View } from 'react-native';
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ReceiptText,
  Target,
  UsersThree,
  Wallet,
} from '@finapp/ui/icons/native';
import { Pressable, Text, useTheme } from '@finapp/ui/native';
import { withAlpha } from '../../tokens';
import { formatMinor } from '@finapp/ui/finance/money';
import { homeCopy } from '../copy';
import type { HomeDashboardData } from '../model';

const copy = homeCopy.metrics;

type Shortcut = { label: string; icon: typeof Wallet; onPress?: () => void };

/**
 * Phone-first summary: one compact balance row, the four period figures in a single row of
 * small tiles, and icon shortcuts to Categories, Goals, Recurring bills and Groups, so the
 * whole summary fits above the fold instead of five tall cards.
 */
export function HomeMetrics({
  data,
  currency,
  onOpenCategories,
  onOpenGoals,
  onOpenBills,
  onOpenGroups,
}: {
  data: HomeDashboardData;
  currency: string;
  onOpenCategories?: () => void;
  onOpenGoals?: () => void;
  onOpenBills?: () => void;
  onOpenGroups?: () => void;
}) {
  const { tokens } = useTheme();
  const tiles = [
    {
      label: copy.spent.short,
      amount: data.spentMinor,
      icon: ArrowDownRight,
      tint: tokens.expense,
    },
    {
      label: copy.income.short,
      amount: data.incomeMinor,
      icon: ArrowUpRight,
      tint: tokens.primary,
    },
    { label: copy.net.short, amount: data.netMinor, icon: ArrowUpRight, tint: tokens.primary },
    {
      label: 'Bills',
      amount: data.upcomingBillsMinor,
      icon: CalendarClock,
      tint: tokens.foregroundMuted,
    },
  ];
  const shortcuts: Shortcut[] = [
    { label: 'Categories', icon: ReceiptText, onPress: onOpenCategories },
    { label: 'Goals', icon: Target, onPress: onOpenGoals },
    { label: 'Recurring', icon: CalendarClock, onPress: onOpenBills },
    { label: 'Groups', icon: UsersThree, onPress: onOpenGroups },
  ];
  return (
    <View accessibilityLabel={copy.label} style={{ gap: 8 }}>
      {/* Balance: one row, lime like the web balance tile. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 14,
          paddingVertical: 11,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: withAlpha(tokens.primary, 0.3),
          backgroundColor: withAlpha(tokens.primary, 0.07),
        }}
      >
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 11,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: withAlpha(tokens.primary, 0.14),
          }}
        >
          <Wallet size={17} color={tokens.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: tokens.foregroundMuted, fontSize: 11.5, lineHeight: 15 }}>
            {copy.balance.label}
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              color: tokens.primary,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 22,
              lineHeight: 27,
              letterSpacing: -0.9,
            }}
          >
            {formatMinor(data.balanceMinor, currency)}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={{ maxWidth: '38%', color: tokens.foregroundSubtle, fontSize: 10.5 }}
        >
          {copy.bills.note(data.upcomingBillsCount)}
        </Text>
      </View>

      {/* Period figures: four small tiles in one row. */}
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {tiles.map(({ label, amount, icon: Icon, tint }) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label} ${formatMinor(amount, currency)}`}
            style={{
              flex: 1,
              minWidth: 0,
              gap: 4,
              paddingHorizontal: 9,
              paddingVertical: 9,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: tokens.border,
              backgroundColor: tokens.card,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon size={13} color={tint} />
              <Text
                numberOfLines={1}
                style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 10.5, lineHeight: 13 }}
              >
                {label}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                color: tokens.foreground,
                fontFamily: 'SpaceGrotesk_500Medium',
                fontSize: 15,
                lineHeight: 19,
                letterSpacing: -0.6,
              }}
            >
              {formatMinor(amount, currency)}
            </Text>
          </View>
        ))}
      </View>

      {/* Shortcuts. */}
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {shortcuts.map(({ label, icon: Icon, onPress }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            disabled={!onPress}
            onPress={onPress}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              alignItems: 'center',
              gap: 5,
              paddingVertical: 9,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: tokens.border,
              backgroundColor: pressed ? tokens.surfaceSubtle : tokens.card,
            })}
          >
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: withAlpha(tokens.primary, 0.12),
              }}
            >
              <Icon size={16} color={tokens.primary} />
            </View>
            <Text numberOfLines={1} style={{ color: tokens.foreground, fontSize: 11 }}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
