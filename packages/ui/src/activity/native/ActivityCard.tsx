import React from 'react';
import { View, type ViewStyle } from 'react-native';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';

type Tokens = ReturnType<typeof useTheme>['tokens'];

/** Shared card surface for the Activity list and sidebar cards (web `.activity-side-card`). */
export function activityCardStyle(tokens: Tokens): ViewStyle {
  return {
    minWidth: 0,
    gap: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.surfaceRaised,
  };
}

export function ActivitySectionHeading({
  title,
  caption,
  aside,
}: {
  title: string;
  caption?: string;
  aside?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 3,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text
          accessibilityRole="header"
          style={{ fontFamily: 'Manrope_500Medium', fontSize: 17, lineHeight: 24 }}
        >
          {title}
        </Text>
        {caption ? (
          <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
            {caption}
          </Text>
        ) : null}
      </View>
      {aside ? (
        <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{aside}</Text>
      ) : null}
    </View>
  );
}
