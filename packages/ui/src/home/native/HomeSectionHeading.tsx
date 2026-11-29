import React from 'react';
import { View } from 'react-native';
import { ArrowUpRight } from '@finapp/ui/icons/native';
import { Text, useTheme } from '@finapp/ui/native';
import { Pressable } from '../../native/Pressable';

/** Native twin of `.finance-home-section-heading`: an eyebrow over the title, action on the right. */
export function HomeSectionHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        minHeight: 38,
        marginBottom: 5,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
      }}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text
          style={{
            color: tokens.foregroundSubtle,
            fontFamily: 'SpaceGrotesk_600SemiBold',
            fontSize: 10,
            lineHeight: 13,
            letterSpacing: 1.3,
          }}
        >
          {eyebrow}
        </Text>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={{
            color: tokens.foreground,
            fontFamily: 'SpaceGrotesk_500Medium',
            fontSize: 16.5,
            lineHeight: 21,
            letterSpacing: -0.9,
          }}
        >
          {title}
        </Text>
      </View>
      {action}
    </View>
  );
}

/** The "See all" / "View all ↗" link in a section heading: muted text, no button chrome. */
export function HomeHeadingAction({
  label,
  onPress,
  arrow = false,
}: {
  label: string;
  onPress: () => void;
  arrow?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 }}
    >
      {({ pressed }) => {
        const color = pressed ? tokens.primary : tokens.foregroundMuted;
        return (
          <>
            <Text style={{ color, fontSize: 12, lineHeight: 16 }}>{label}</Text>
            {arrow ? <ArrowUpRight size={14} color={color} /> : null}
          </>
        );
      }}
    </Pressable>
  );
}

/** An empty state's call to action: an underlined text link, as on the web dashboard. */
export function HomeEmptyAction({ label, onPress }: { label: string; onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={{ marginTop: 4 }}
    >
      {({ pressed }) => (
        <Text
          style={{
            color: pressed ? tokens.primary : tokens.foreground,
            fontSize: 16,
            lineHeight: 22,
            textDecorationLine: 'underline',
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** Web `.finance-home-panel`: a bordered card, 17px radius, 14px padding at phone width. */
export function HomePanel({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        gap: 10,
        padding: 14,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: tokens.border,
        backgroundColor: tokens.card,
      }}
    >
      {children}
    </View>
  );
}
