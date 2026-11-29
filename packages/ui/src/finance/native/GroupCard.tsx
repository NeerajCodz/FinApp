import React from 'react';
import { View, type PressableProps } from 'react-native';
import { Crown } from 'lucide-react-native';
import { ChatCircle } from '@finapp/ui/icons/native';
import { Button, Text, Typography, useTheme } from '@finapp/ui/native';
import { withAlpha } from '../../tokens';
import { GroupAvatar, GroupPanel, GroupTile } from './GroupPrimitives';

/** One group in the overview list: identity, your balance and the open/chat actions (web twin). */
export function GroupCard({
  name,
  meta,
  balance,
  meaning,
  icon,
  color,
  description,
  members = [],
  role,
  onPress,
  onOpenChat,
}: {
  name: string;
  meta: string;
  balance: string;
  meaning: string;
  icon?: string;
  color?: string;
  description?: string;
  members?: readonly { name: string; avatarId?: string; avatarUrl?: string | null }[];
  role?: string;
  onPress?: PressableProps['onPress'];
  onOpenChat?: PressableProps['onPress'];
}) {
  const { tokens } = useTheme();
  const lower = meaning.toLowerCase();
  const balanceColor = lower.includes('you owe')
    ? tokens.expense
    : lower.includes('owed')
      ? tokens.income
      : tokens.foreground;
  const manager = role === 'admin' || role === 'owner';
  return (
    <GroupPanel style={{ padding: 18, gap: 12, borderRadius: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <GroupTile icon={icon} color={color} size={55} />
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <Text
            numberOfLines={1}
            style={{ color: tokens.foreground, fontSize: 17, fontFamily: 'Manrope_700Bold' }}
          >
            {name}
          </Text>
          {!!description && (
            <Typography variant="caption" numberOfLines={2}>
              {description}
            </Typography>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {members.length > 0 && (
              <View style={{ flexDirection: 'row' }}>
                {members.slice(0, 4).map((member, index) => (
                  <View
                    key={`${member.name}-${index}`}
                    style={{
                      marginLeft: index ? -8 : 0,
                      borderRadius: 16,
                      borderWidth: 2,
                      borderColor: tokens.surfaceSubtle,
                    }}
                  >
                    <GroupAvatar {...member} size={28} />
                  </View>
                ))}
              </View>
            )}
            <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
              {meta}
            </Text>
          </View>
          {!!role && (
            <View
              style={{
                alignSelf: 'flex-start',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                borderRadius: 6,
                paddingHorizontal: 8,
                paddingVertical: 3,
                backgroundColor: manager ? withAlpha(tokens.primary, 0.1) : tokens.surfaceRaised,
              }}
            >
              {manager ? <Crown size={13} color={tokens.primary} fill={tokens.primary} /> : null}
              <Text
                style={{
                  color: manager ? tokens.primary : tokens.foregroundMuted,
                  fontSize: 11,
                  lineHeight: 15,
                }}
              >
                {role === 'owner'
                  ? 'Group owner'
                  : role === 'admin'
                    ? 'You are an admin'
                    : 'Member'}
              </Text>
            </View>
          )}
          <View style={{ gap: 3, marginTop: 4 }}>
            <Text style={{ color: balanceColor, fontSize: 13, lineHeight: 18 }}>{meaning}</Text>
            <Text
              style={{
                color: balanceColor,
                fontSize: 23,
                lineHeight: 30,
                fontFamily: 'Manrope_700Bold',
                fontVariant: ['tabular-nums'],
              }}
            >
              {balance}
            </Text>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {!!onPress && (
          <Button size="sm" variant="outline" onPress={onPress} accessibilityLabel={`View ${name}`}>
            View group
          </Button>
        )}
        {!!onOpenChat && (
          <Button
            size="sm"
            variant="outline"
            onPress={onOpenChat}
            accessibilityLabel={`Open chat for ${name}`}
          >
            <ChatCircle size={16} color={tokens.foreground} />
            <Text
              style={{
                color: tokens.foreground,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 13,
                marginLeft: 6,
              }}
            >
              Open chat
            </Text>
          </Button>
        )}
      </View>
    </GroupPanel>
  );
}
