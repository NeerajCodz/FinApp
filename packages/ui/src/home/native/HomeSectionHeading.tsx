import React from 'react';
import { View } from 'react-native';
import { ArrowUpRight } from '@finapp/ui/icons/native';
import { Button, Text, Typography, useTheme } from '@finapp/ui/native';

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
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <View style={{ flex: 1, gap: 2, paddingRight: 8 }}>
        <Text
          style={{
            color: tokens.foregroundSubtle,
            fontFamily: 'SpaceGrotesk_600SemiBold',
            fontSize: 10,
            lineHeight: 14,
            letterSpacing: 1.3,
          }}
        >
          {eyebrow}
        </Text>
        <Typography variant="heading" numberOfLines={1}>
          {title}
        </Typography>
      </View>
      {action}
    </View>
  );
}

/** The "See all" / "View all" link in a section heading, optionally with the open arrow. */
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
    <Button variant="ghost" size="sm" onPress={onPress} accessibilityLabel={label}>
      {label}
      {arrow ? (
        <ArrowUpRight size={14} color={tokens.foregroundMuted} style={{ marginLeft: 4 }} />
      ) : null}
    </Button>
  );
}
