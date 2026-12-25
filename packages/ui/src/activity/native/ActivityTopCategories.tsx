import React from 'react';
import { View } from 'react-native';
import { Pressable } from '../../native/Pressable';
import { Text } from '../../native/typography';
import { CategoryIcon } from '../../finance/native/CategoryIcon';
import { useTheme } from '../../native/ThemeProvider';
import { ActivitySectionHeading, activityCardStyle } from './ActivityCard';

export type ActivityCategoryItem = {
  id: string;
  name: string;
  icon: string;
  amount: string;
  share: number;
};

/** Native twin of the web Activity "Top categories" card. */
export function ActivityTopCategories({
  items,
  rangeLabel,
  onSelect,
}: {
  items: readonly ActivityCategoryItem[];
  rangeLabel: string;
  onSelect: (id: string) => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={activityCardStyle(tokens)}>
      <ActivitySectionHeading
        title="Top categories"
        caption={`Expenses less refunds · ${rangeLabel}`}
      />
      {items.length ? (
        items.map((item, index) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${item.amount}, ${Number.isFinite(item.share) ? `${item.share}% of net spending` : 'share unavailable'}`}
            onPress={() => onSelect(item.id)}
            style={({ pressed }) => ({
              gap: 7,
              minHeight: 56,
              paddingVertical: 9,
              borderBottomWidth: index === items.length - 1 ? 0 : 1,
              borderBottomColor: tokens.borderSubtle,
              opacity: pressed ? 0.72 : 1,
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <CategoryIcon label={item.name} icon={item.icon} />
              <Text
                numberOfLines={1}
                style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 17 }}
              >
                {item.name}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  maxWidth: '45%',
                  fontSize: 13,
                  lineHeight: 18,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {item.amount}
              </Text>
            </View>
            <View
              style={{
                height: 4,
                overflow: 'hidden',
                borderRadius: 999,
                backgroundColor: tokens.borderSubtle,
              }}
            >
              <View
                style={{
                  width: `${Number.isFinite(item.share) ? Math.max(0, Math.min(100, item.share)) : 0}%`,
                  height: '100%',
                  borderRadius: 999,
                  backgroundColor: index === 0 ? tokens.primary : tokens.foregroundMuted,
                }}
              />
            </View>
          </Pressable>
        ))
      ) : (
        <Text style={{ color: tokens.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
          No posted expenses or refunds in this range.
        </Text>
      )}
    </View>
  );
}
