import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { Avatar, Text, useTheme } from '@finapp/ui/native';
import type { SocialProfileSummary } from '../social';
import { withAlpha } from '../../tokens';

export function SocialPersonRow({
  profile,
  detail,
  action,
  onPress,
  compact = false,
}: {
  profile: SocialProfileSummary;
  detail?: string;
  action?: React.ReactNode;
  onPress?: () => void;
  compact?: boolean;
}) {
  const { tokens } = useTheme();
  const identity = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
      <Avatar
        label={profile.displayName}
        initials={profile.displayName.trim().slice(0, 2).toLocaleUpperCase() || 'F'}
        size={compact ? 40 : 48}
        avatarId={profile.avatarId}
        imageUrl={profile.avatarUrl ?? undefined}
      />
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ color: tokens.foreground, fontSize: 15, lineHeight: 20, fontWeight: '600' }}
        >
          {profile.displayName}
        </Text>
        {!!profile.username && (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
            @{profile.username.replace(/^@+/, '')}
          </Text>
        )}
        {!!detail && (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 12 }} numberOfLines={1}>
            {detail}
          </Text>
        )}
      </View>
    </View>
  );
  return (
    <View
      style={{
        minHeight: compact ? 58 : 72,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: compact ? 0 : 12,
        paddingVertical: compact ? 5 : 12,
        borderRadius: 15,
        borderWidth: compact ? 0 : 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: compact ? 'transparent' : tokens.card,
      }}
    >
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${profile.displayName}'s profile`}
          onPress={onPress}
          style={{ flex: 1 }}
        >
          {identity}
        </Pressable>
      ) : (
        identity
      )}
      {action}
    </View>
  );
}

export function SocialSection({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View accessibilityLabel={title} style={{ gap: 12 }}>
      <View
        style={{
          minHeight: 28,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text
            accessibilityRole="header"
            style={{ color: tokens.foreground, fontSize: 17, lineHeight: 24, fontWeight: '700' }}
          >
            {title}
          </Text>
          {count !== undefined ? (
            <Text style={{ color: tokens.foregroundMuted, fontSize: 14, fontWeight: '500' }}>
              {count}
            </Text>
          ) : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

/** A small number with its label (web SocialStat twin). */
export function SocialStat({
  label,
  value,
  detail,
  icon,
  style,
}: {
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          padding: 15,
          backgroundColor: tokens.card,
        },
        style,
      ]}
    >
      {icon ? (
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 13,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: withAlpha(tokens.primary, 0.13),
          }}
        >
          {icon}
        </View>
      ) : null}
      <View style={{ gap: 4, minWidth: 0 }}>
        <Text style={{ color: tokens.foreground, fontSize: 18, lineHeight: 24, fontWeight: '700' }}>
          {value}
        </Text>
        <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>{label}</Text>
        {detail ? (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 11 }}>{detail}</Text>
        ) : null}
      </View>
    </View>
  );
}
