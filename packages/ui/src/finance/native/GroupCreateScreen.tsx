import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton, Input, Label, Typography, useTheme } from '@finapp/ui/native';
import { ArrowLeft, CaretRight, X } from '@finapp/ui/icons/native';
import { Pressable } from '../../native/Pressable';
import { space } from '../../tokens';
import { DEFAULT_GROUP_COLOR } from '../groupColor';
import { EntityColorPicker } from './EntityColorPicker';
import { EntityIconPicker } from './EntityIconPicker';
import {
  GroupAvatar,
  GroupMetadataFields,
  GroupTile,
  type GroupMetadataFieldsProps,
} from './GroupPrimitives';

export type GroupCreateSuggestion = {
  id: string;
  avatarId?: string;
  avatarUrl?: string | null;
  username?: string;
  displayName?: string;
};
export type GroupCreateScreenProps = GroupMetadataFieldsProps & {
  name: string;
  onBack: () => void;
  onNameChange: (value: string) => void;
  currency: string;
  currencies: readonly string[];
  onCurrencyChange: (value: string) => void;
  icon?: string;
  onIconChange: (value?: string) => void;
  color?: string;
  onColorChange: (value?: string) => void;
  contacts: readonly { name: string; phone: string }[];
  onChooseContact: () => void;
  phoneVerified: boolean;
  contactBusy: boolean;
  onRemoveContact: (index: number) => void;
  usernameInput: string;
  onUsernameInputChange: (value: string) => void;
  usernames: readonly string[];
  suggestions?: readonly GroupCreateSuggestion[];
  onAddUsername: (username?: string) => void;
  onRemoveUsername: (username: string) => void;
  error?: string;
  saving: boolean;
  onSubmit: () => void;
};

export function GroupCreateScreen(p: GroupCreateScreenProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [showTemplates, setShowTemplates] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const templates = [
    {
      name: 'Trip with friends',
      icon: 'phosphor:TreePalm',
      color: tokens.income,
      text: 'Travel, meals, and shared activities.',
    },
    {
      name: 'Flatmates',
      icon: 'phosphor:House',
      color: tokens.split,
      text: 'Rent, utilities, and household expenses.',
    },
    {
      name: 'Office group',
      icon: 'phosphor:Briefcase',
      color: tokens.warning,
      text: 'Team lunches and work-related expenses.',
    },
    {
      name: 'Event',
      icon: 'phosphor:CalendarBlank',
      color: tokens.expense,
      text: 'Parties, weddings, and special occasions.',
    },
    {
      name: 'Custom group',
      icon: 'phosphor:GearSix',
      color: DEFAULT_GROUP_COLOR,
      text: 'Start with your own name and appearance.',
    },
  ];
  const inviteCount = p.usernames.length + p.contacts.length;
  const showSuggestions = p.usernameInput.trim().replace(/^@+/, '').length >= 2;
  const gutters = { paddingLeft: insets.left + space.md, paddingRight: insets.right + space.md };
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.screen, { backgroundColor: tokens.background }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, gutters, { paddingTop: insets.top + space.sm }]}
      >
        <View style={styles.row}>
          <IconButton
            label="Cancel group creation"
            variant="ghost"
            disabled={p.saving}
            onPress={p.onBack}
            style={styles.iconTarget}
          >
            <ArrowLeft size={20} color={tokens.foreground} />
          </IconButton>
          <Typography variant="title" accessibilityRole="header" style={styles.identity}>
            New group
          </Typography>
        </View>

        <View style={styles.stack}>
          <View style={styles.row}>
            <GroupTile icon={p.icon} color={p.color} size={42} />
            <View style={styles.identity}>
              <Label style={styles.fieldLabel}>Group name *</Label>
              <Input
                accessibilityLabel="Group name"
                value={p.name}
                onChangeText={p.onNameChange}
                placeholder="e.g. Weekend trip"
                maxLength={80}
                editable={!p.saving}
              />
            </View>
          </View>
          <View>
            <Label style={styles.fieldLabel}>Currency *</Label>
            <Input
              accessibilityLabel="Group currency"
              value={p.currency}
              onChangeText={p.onCurrencyChange}
              autoCapitalize="characters"
              maxLength={3}
              placeholder="Currency code"
              editable={!p.saving}
            />
          </View>
          {p.currencies.length ? (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.currencyOptions}
            >
              {p.currencies.map((currency) => (
                <Button
                  key={currency}
                  size="sm"
                  variant={p.currency === currency ? 'secondary' : 'outline'}
                  accessibilityState={{ selected: p.currency === currency, disabled: p.saving }}
                  disabled={p.saving}
                  onPress={() => p.onCurrencyChange(currency)}
                  style={styles.target}
                >
                  {currency}
                </Button>
              ))}
            </ScrollView>
          ) : null}
        </View>

        <View style={[styles.section, { borderColor: tokens.borderSubtle }]}>
          <Typography variant="heading" accessibilityRole="header">
            Invite people {inviteCount ? `(${inviteCount})` : '(optional)'}
          </Typography>
          <View style={styles.row}>
            <Input
              accessibilityLabel="Add member username"
              style={styles.identity}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Search or add @username"
              value={p.usernameInput}
              onChangeText={p.onUsernameInputChange}
              onSubmitEditing={() => p.onAddUsername()}
              editable={!p.saving}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={p.saving}
              onPress={() => p.onAddUsername()}
              style={styles.target}
            >
              Add
            </Button>
          </View>
          {showSuggestions ? (
            <View accessibilityLiveRegion="polite">
              {p.suggestions === undefined ? (
                <Typography variant="caption">Searching profiles…</Typography>
              ) : !p.suggestions.length ? (
                <Typography variant="caption">No matching usernames found.</Typography>
              ) : (
                p.suggestions.map((person) => {
                  const selected = Boolean(
                    person.username && p.usernames.includes(person.username),
                  );
                  const name = person.displayName || person.username || 'Finapp user';
                  const disabled = !person.username || selected || p.saving;
                  return (
                    <Pressable
                      key={person.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${selected ? 'Added' : 'Add'} ${name}${person.username ? `, @${person.username}` : ''}`}
                      accessibilityState={{ disabled, selected }}
                      disabled={disabled}
                      onPress={() => p.onAddUsername(person.username)}
                      style={({ pressed }) => [
                        styles.row,
                        styles.listRow,
                        { borderColor: tokens.borderSubtle },
                        pressed && styles.pressed,
                      ]}
                    >
                      <GroupAvatar
                        name={name}
                        avatarId={person.avatarId}
                        avatarUrl={person.avatarUrl}
                        size={32}
                      />
                      <View style={styles.identity}>
                        <Typography variant="label">{name}</Typography>
                        <Typography variant="caption">
                          {person.username ? `@${person.username}` : 'Username unavailable'}
                        </Typography>
                      </View>
                      <Typography
                        variant="small"
                        style={{ color: disabled ? tokens.foregroundMuted : tokens.primary }}
                      >
                        {selected ? 'Added' : 'Add'}
                      </Typography>
                    </Pressable>
                  );
                })
              )}
            </View>
          ) : null}
          <View style={styles.row}>
            <Typography variant="caption" style={styles.identity}>
              {p.phoneVerified
                ? 'Only the selected contact’s name and phone number are used.'
                : 'Contact invites unlock after your phone number is manually verified in Profile.'}
            </Typography>
            {p.phoneVerified ? (
              <Button
                variant="outline"
                size="sm"
                disabled={p.contactBusy || p.saving}
                onPress={p.onChooseContact}
                style={styles.target}
              >
                {p.contactBusy ? 'Opening…' : 'Contacts'}
              </Button>
            ) : null}
          </View>
          {inviteCount ? (
            <View>
              {p.usernames.map((username) => (
                <InviteRow
                  key={username}
                  name={username}
                  label={`@${username}`}
                  disabled={p.saving}
                  onRemove={() => p.onRemoveUsername(username)}
                />
              ))}
              {p.contacts.map((contact, index) => (
                <InviteRow
                  key={`${contact.phone}-${index}`}
                  name={contact.name}
                  label={contact.name}
                  disabled={p.saving}
                  onRemove={() => p.onRemoveContact(index)}
                />
              ))}
            </View>
          ) : null}
        </View>

        <View style={[styles.section, { borderColor: tokens.borderSubtle }]}>
          <Typography variant="heading" accessibilityRole="header">
            Appearance
          </Typography>
          <View style={styles.wrap}>
            <EntityIconPicker
              mode="phosphor"
              value={p.icon}
              onChange={p.onIconChange}
              label="Group icon"
            />
            <EntityColorPicker
              value={p.color}
              onChange={p.onColorChange}
              disabled={p.saving}
              label="Group color"
            />
          </View>
          <Disclosure
            label="Use a template"
            expanded={showTemplates}
            onPress={() => setShowTemplates((open) => !open)}
          />
          {showTemplates ? (
            <View>
              {templates.map((template) => (
                <Pressable
                  key={template.name}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${template.name} template`}
                  disabled={p.saving}
                  onPress={() => {
                    p.onNameChange(template.name);
                    p.onDescriptionChange?.(template.text);
                    p.onIconChange(template.icon);
                    p.onColorChange(template.color);
                    setShowTemplates(false);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    styles.listRow,
                    { borderColor: tokens.borderSubtle },
                    pressed && styles.pressed,
                  ]}
                >
                  <GroupTile icon={template.icon} color={template.color} size={34} />
                  <View style={styles.identity}>
                    <Typography variant="label">{template.name}</Typography>
                    <Typography variant="caption">{template.text}</Typography>
                  </View>
                  <CaretRight size={16} color={tokens.primary} />
                </Pressable>
              ))}
            </View>
          ) : null}
          <Disclosure
            label="Description, type, location and dates"
            expanded={showDetails}
            onPress={() => setShowDetails((open) => !open)}
          />
          {showDetails ? <GroupMetadataFields {...p} disabled={p.saving} /> : null}
        </View>
      </ScrollView>
      <View style={[styles.footer, { borderColor: tokens.borderSubtle }]}>
        <View style={[styles.footerContent, gutters, { paddingBottom: insets.bottom + space.sm }]}>
          {p.error ? (
            <Typography
              accessibilityRole="alert"
              variant="small"
              style={{ color: tokens.destructive }}
            >
              {p.error}
            </Typography>
          ) : null}
          <Button
            disabled={p.saving || !p.name.trim() || !p.currency || !p.icon || !p.color}
            onPress={p.onSubmit}
          >
            {p.saving ? 'Saving locally…' : 'Create group'}
          </Button>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function InviteRow({
  name,
  label,
  disabled,
  onRemove,
}: {
  name: string;
  label: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.row, styles.listRow, { borderColor: tokens.borderSubtle }]}>
      <GroupAvatar name={name} size={30} />
      <Typography variant="small" style={styles.identity}>
        {label}
      </Typography>
      <IconButton
        label={`Remove ${label}`}
        variant="ghost"
        onPress={onRemove}
        disabled={disabled}
        style={styles.iconTarget}
      >
        <X size={18} color={tokens.foregroundMuted} />
      </IconButton>
    </View>
  );
}

function Disclosure({
  label,
  expanded,
  onPress,
}: {
  label: string;
  expanded: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        styles.listRow,
        { borderColor: tokens.borderSubtle },
        pressed && styles.pressed,
      ]}
    >
      <Typography variant="label" style={styles.identity}>
        {label}
      </Typography>
      <CaretRight size={18} color={tokens.primary} style={expanded ? styles.expanded : undefined} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingBottom: space.lg,
    gap: space.lg,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stack: { gap: space.sm },
  identity: { flex: 1, minWidth: 0 },
  currencyOptions: { gap: space.sm },
  target: { minHeight: 48, minWidth: 48 },
  iconTarget: { minHeight: 48, minWidth: 48 },
  fieldLabel: { marginBottom: space.xs },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.md, gap: space.sm },
  listRow: {
    minHeight: 48,
    paddingVertical: space.xxs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pressed: { opacity: 0.7 },
  expanded: { transform: [{ rotate: '90deg' }] },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
  footerContent: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingTop: space.sm,
    gap: space.sm,
  },
});
