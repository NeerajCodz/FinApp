import React from 'react';
import { View } from 'react-native';
import { ArrowUpRight, Plus } from '@finapp/ui/icons/native';
import { ListBullets } from 'phosphor-react-native';
import { Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { EntityIcon } from '../../finance/native/EntityIconPicker';
import type { HomeListSummary } from '../types';
import { HomeHeadingAction, HomePanel, HomeSectionHeading } from './HomeSectionHeading';

export function HomeLists({
  lists,
  loading,
  onOpen,
  onSeeAll,
  onCreate,
}: {
  lists: readonly HomeListSummary[];
  loading: boolean;
  onOpen: (id: string) => void;
  onSeeAll: () => void;
  onCreate: () => void;
}) {
  const { tokens } = useTheme();
  const iconTile = {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  } as const;
  return (
    <HomePanel>
      <HomeSectionHeading
        eyebrow="YOUR COLLECTIONS"
        title="Lists"
        action={<HomeHeadingAction label="See all" onPress={onSeeAll} />}
      />
      {loading ? (
        <Typography variant="small">Loading lists…</Typography>
      ) : lists.length ? (
        <View style={{ gap: 4 }}>
          {lists.slice(0, 3).map((list) => (
            <Pressable
              key={list.id}
              accessibilityRole="button"
              onPress={() => onOpen(list.id)}
              style={({ pressed }) => ({
                minHeight: 56,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 11,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <View style={iconTile}>
                <EntityIcon
                  value={list.icon ?? 'phosphor:ListBullets'}
                  size={20}
                  color={list.color ?? tokens.primary}
                />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Typography variant="bodyLarge" numberOfLines={1}>
                  {list.name}
                </Typography>
                <Typography variant="caption" numberOfLines={1}>
                  {list.transactionCount}{' '}
                  {list.transactionCount === 1 ? 'transaction' : 'transactions'}
                  {list.access === 'shared' ? ' · Shared with you' : ''}
                </Typography>
              </View>
              <ArrowUpRight size={15} color={tokens.foregroundMuted} />
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={onCreate}
            style={({ pressed }) => ({
              minHeight: 42,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              opacity: pressed ? 0.2 : 1,
            })}
          >
            <Plus size={16} color={tokens.foregroundMuted} />
            <Text style={{ color: tokens.foregroundMuted }}>New list</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={onCreate}
          style={({ pressed }) => ({
            minHeight: 50,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            opacity: pressed ? 0.2 : 1,
          })}
        >
          <View style={iconTile}>
            <ListBullets size={19} color={tokens.foregroundMuted} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Typography variant="bodyLarge">Create your first list</Typography>
            <Typography variant="caption">Collect transactions and share them.</Typography>
          </View>
          <ArrowUpRight size={15} color={tokens.foregroundMuted} />
        </Pressable>
      )}
    </HomePanel>
  );
}
