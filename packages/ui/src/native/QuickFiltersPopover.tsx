import React, { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { Pressable } from './Pressable';
import { Filter } from '@finapp/ui/icons/native';
import { Typography } from './typography';
import { useTheme } from './ThemeProvider';
import type { QuickFilterGroup } from '../quickFilters';

function FilterGroup({ group }: { group: QuickFilterGroup }) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Typography variant="small" accessibilityRole="header">
        {group.label}
      </Typography>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {group.options.map((option) => {
          const selected = option.value === group.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => group.onChange(option.value)}
              style={({ pressed }) => ({
                minHeight: 44,
                justifyContent: 'center',
                borderRadius: 18,
                borderWidth: 1,
                borderColor: selected ? tokens.primary : tokens.borderSubtle,
                backgroundColor: selected ? tokens.surfaceSubtle : 'transparent',
                paddingHorizontal: 11,
                paddingVertical: 8,
                opacity: pressed ? 0.2 : 1,
              })}
            >
              <Typography
                variant="caption"
                style={{ color: selected ? tokens.primary : tokens.foreground }}
              >
                {option.label}
              </Typography>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function QuickFiltersPopover({
  groups,
  activeCount = 0,
}: {
  groups: readonly QuickFilterGroup[];
  activeCount?: number;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={activeCount ? `Filters, ${activeCount} active` : 'Filters'}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          borderWidth: 1,
          borderColor: pressed || activeCount ? tokens.primary : tokens.borderSubtle,
          borderRadius: 8,
          backgroundColor: tokens.surfaceSubtle,
          paddingHorizontal: 12,
          opacity: pressed ? 0.2 : 1,
        })}
      >
        <Filter size={15} color={tokens.foreground} />
        <Typography variant="small">Filters{activeCount ? ` (${activeCount})` : ''}</Typography>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            onPress={close}
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              backgroundColor: tokens.overlay,
            }}
          />
          <View
            accessibilityLabel="Filters"
            accessibilityViewIsModal
            style={{
              width: '100%',
              maxWidth: 440,
              maxHeight: '88%',
              gap: 16,
              padding: 18,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
              backgroundColor: tokens.surfaceRaised,
              elevation: 12,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Typography variant="heading">Filters</Typography>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close filters"
                onPress={close}
                style={({ pressed }) => ({
                  minHeight: 44,
                  minWidth: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Typography variant="bodyLarge">×</Typography>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ gap: 18 }} showsVerticalScrollIndicator={false}>
              {groups.map((group) => (
                <FilterGroup key={group.id} group={group} />
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={close}
              style={({ pressed }) => ({
                alignSelf: 'flex-end',
                borderRadius: 10,
                backgroundColor: tokens.primary,
                paddingHorizontal: 15,
                minHeight: 44,
                justifyContent: 'center',
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Typography variant="small" style={{ color: tokens.primaryForeground }}>
                Done
              </Typography>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}
