import React from 'react';
import { TextInput, View } from 'react-native';
import { ChartLineUp, MagnifyingGlass, Plus, X } from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { Text } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';

/** Native twin of the web Activity header: title, search and the round analytics action. */
export function ActivityHeader({
  query,
  onQueryChange,
  onClearQuery,
  onOpenAnalytics,
  onAddTransaction,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  onClearQuery: () => void;
  onOpenAnalytics: () => void;
  onAddTransaction?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 5 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: 'SpaceGrotesk_600SemiBold',
            fontSize: 32,
            lineHeight: 38,
            letterSpacing: -1,
          }}
        >
          Activity
        </Text>
        <Text style={{ color: tokens.foregroundMuted, fontSize: 16, lineHeight: 22 }}>
          See what came in, what went out, and where it went.
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 50,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 9,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
            borderRadius: 8,
            paddingHorizontal: 12,
            backgroundColor: tokens.surfaceSubtle,
          }}
        >
          <MagnifyingGlass size={17} color={tokens.foregroundMuted} />
          <TextInput
            accessibilityLabel="Search transactions"
            placeholder="Search transactions…"
            placeholderTextColor={tokens.foregroundSubtle}
            selectionColor={tokens.primary}
            cursorColor={tokens.primary}
            value={query}
            onChangeText={onQueryChange}
            returnKeyType="search"
            autoCorrect={false}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 48,
              paddingVertical: 10,
              color: tokens.foreground,
              fontFamily: 'Manrope_400Regular',
              fontSize: 15,
            }}
          />
          {query.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={onClearQuery}
              style={{
                width: 48,
                minHeight: 48,
                marginRight: -10,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={15} color={tokens.foregroundMuted} />
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={onAddTransaction ? 'Add transaction' : 'Open analytics'}
          onPress={onAddTransaction ?? onOpenAnalytics}
          style={({ pressed }) => ({
            width: 48,
            height: 48,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: pressed ? tokens.primary : tokens.borderSubtle,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: onAddTransaction ? tokens.primary : tokens.surfaceSubtle,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          {onAddTransaction ? (
            <Plus size={25} color={tokens.primaryForeground} />
          ) : (
            <ChartLineUp size={20} color={tokens.primary} />
          )}
        </Pressable>
      </View>
    </View>
  );
}
