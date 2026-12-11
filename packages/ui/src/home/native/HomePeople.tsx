import React from 'react';
import { ScrollView, View } from 'react-native';
import { ArrowUpRight, UsersThree } from '@finapp/ui/icons/native';
import { Avatar, Pressable, Text, Typography, useTheme } from '@finapp/ui/native';
import { formatMinor } from '@finapp/ui/finance/money';
import { FinanceEmptyState } from '../../finance/native/FinanceEmptyState';
import { homeCopy } from '../copy';
import type { HomePerson } from '../types';
import { HomePanel, HomeSectionHeading } from './HomeSectionHeading';

const copy = homeCopy.people;

export function HomePeople({
  people,
  loading,
  error,
  currency,
  onOpenPerson,
}: {
  people: readonly HomePerson[];
  loading: boolean;
  error: boolean;
  currency: string;
  onOpenPerson: (username: string) => void;
}) {
  const { tokens } = useTheme();
  return (
    <HomePanel>
      <HomeSectionHeading
        eyebrow={copy.eyebrow}
        title={copy.title}
        action={<UsersThree size={18} color={tokens.foregroundMuted} />}
      />
      {loading ? (
        <Typography variant="small">{copy.loading}</Typography>
      ) : error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: tokens.foregroundMuted, lineHeight: 20 }}
        >
          {copy.error}
        </Text>
      ) : people.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 9, paddingRight: 4 }}
        >
          {people.map((person) => (
            <Pressable
              key={person.id}
              accessibilityRole={person.username ? 'button' : undefined}
              accessibilityLabel={`${person.name}, ${copy.count(person.transactionCount)}`}
              disabled={!person.username}
              onPress={() => person.username && onOpenPerson(person.username)}
              style={({ pressed }) => ({
                width: 142,
                minHeight: 144,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                borderRadius: 15,
                padding: 12,
                backgroundColor: tokens.surfaceSubtle,
                opacity: pressed ? 0.76 : 1,
              })}
            >
              <View style={{ position: 'absolute', top: 10, right: 10 }}>
                <ArrowUpRight size={14} color={tokens.foregroundMuted} />
              </View>
              <Avatar
                initials={person.name.trim().slice(0, 1).toLocaleUpperCase() || 'F'}
                label={person.name}
                avatarId={person.avatarId}
                imageUrl={person.image}
                size={42}
              />
              <Typography
                variant="bodyLarge"
                numberOfLines={1}
                style={{ maxWidth: 120, fontSize: 14 }}
              >
                {person.name}
              </Typography>
              <Typography variant="caption" numberOfLines={1}>
                {copy.count(person.transactionCount)}
              </Typography>
              <Typography variant="small" numberOfLines={1}>
                {formatMinor(person.amountMinor, currency)}
              </Typography>
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <FinanceEmptyState
          kind="group"
          compact
          title={copy.emptyTitle}
          description={copy.emptyDescription}
        />
      )}
    </HomePanel>
  );
}
