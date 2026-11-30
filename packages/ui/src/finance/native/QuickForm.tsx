/**
 * Compact building blocks shared by the transaction and group expense forms: an icon header,
 * an icon type switch, an inline amount row (system keyboard, no on-screen keypad), icon chips
 * that open pickers, small icon toggles for optional extras, a picker sheet and a sticky action.
 * The web twin in `../web/QuickForm.tsx` has the same names and props.
 */
import React from 'react';
import { Image, KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native';
import { Camera, FileText, FolderOpen, ImageUp } from 'lucide-react-native';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  UsersThree,
  X,
} from '../../icons/native';
import { Button, Separator, Sheet, Text, Typography, useTheme } from '@finapp/ui/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../../native/Pressable';
import { withAlpha } from '../../tokens';

export type QuickType = 'expense' | 'income' | 'transfer' | 'split';

const typeMeta: Record<
  QuickType,
  { label: string; Icon: React.ComponentType<{ size?: number; color?: string }> }
> = {
  expense: { label: 'Expense', Icon: ArrowDownRight },
  income: { label: 'Income', Icon: ArrowUpRight },
  transfer: { label: 'Transfer', Icon: ArrowLeftRight },
  split: { label: 'Split', Icon: UsersThree },
};

export function currencySymbol(currency: string): string {
  if (!currency) return '—';
  try {
    const part = new Intl.NumberFormat(undefined, { style: 'currency', currency })
      .formatToParts(0)
      .find((item) => item.type === 'currency');
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}

/** Full-screen form frame: header, scrolling body and an always visible primary action. */
export function QuickFormLayout({
  header,
  children,
  footer,
}: {
  header: React.ReactNode;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ flex: 1, backgroundColor: tokens.background }}
    >
      <View style={{ paddingTop: insets.top + 4, paddingHorizontal: 12 }}>{header}</View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 4,
          paddingBottom: 16,
          gap: 12,
        }}
      >
        {children}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: 16,
          paddingTop: 10,
          paddingBottom: Math.max(insets.bottom, 12),
          borderTopWidth: 1,
          borderTopColor: tokens.borderSubtle,
          backgroundColor: tokens.background,
        }}
      >
        {footer}
      </View>
    </KeyboardAvoidingView>
  );
}

export function QuickIconButton({
  label,
  onPress,
  children,
  active = false,
  disabled = false,
  tone,
}: {
  /** Accessible name; icon buttons show no text. */
  label: string;
  onPress?: () => void;
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  tone?: 'warning' | 'destructive';
}) {
  const { tokens } = useTheme();
  const accent = tone ? tokens[tone] : tokens.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: active || tone ? accent : tokens.borderSubtle,
        backgroundColor:
          active || tone
            ? withAlpha(accent, 0.12)
            : pressed
              ? tokens.surfaceRaised
              : tokens.surfaceSubtle,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

export function QuickFormHeader({
  title,
  onClose,
  closeLabel = 'Cancel',
  action,
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
  /** Right side, e.g. the receipt scan button. */
  action?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        onPress={onClose}
        hitSlop={8}
        style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
      >
        <X size={22} color={tokens.foreground} />
      </Pressable>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={{ flex: 1, fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 19, lineHeight: 24 }}
      >
        {title}
      </Text>
      {action}
    </View>
  );
}

/** One-row icon switch: expense / income / transfer (and split where it applies). */
export function TypeSegment({
  value,
  types,
  onChange,
  disabled = false,
}: {
  value: QuickType;
  types: readonly QuickType[];
  onChange: (type: QuickType) => void;
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: 'row',
        padding: 3,
        gap: 3,
        borderRadius: 12,
        backgroundColor: tokens.surfaceSubtle,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      {types.map((type) => {
        const { label, Icon } = typeMeta[type];
        const selected = type === value;
        const color = !selected
          ? tokens.foregroundMuted
          : type === 'expense'
            ? tokens.expense
            : type === 'income'
              ? tokens.income
              : type === 'split'
                ? tokens.split
                : tokens.foreground;
        return (
          <Pressable
            key={type}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => onChange(type)}
            style={{
              flex: 1,
              minHeight: 38,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              borderRadius: 9,
              backgroundColor: selected ? tokens.surfaceRaised : 'transparent',
            }}
          >
            <Icon size={16} color={color} />
            <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Large inline amount with a currency chip; uses the system decimal keyboard. */
export function AmountRow({
  currency,
  value,
  onChangeText,
  total,
  autoFocus = false,
  disabled = false,
  flagged = false,
  error,
}: {
  currency: string;
  value: string;
  onChangeText: (value: string) => void;
  /** Read-only total (itemized); replaces the input. */
  total?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  flagged?: boolean;
  error?: string;
}) {
  const { tokens } = useTheme();
  const big = {
    fontFamily: 'SpaceGrotesk_600SemiBold',
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums' as const],
    // Android pads text for accents by default, which pushed the digits below centre.
    includeFontPadding: false,
    textAlignVertical: 'center' as const,
  };
  return (
    <View style={{ gap: 4 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          paddingHorizontal: 12,
          height: 76,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: error ? tokens.destructive : flagged ? tokens.warning : tokens.borderSubtle,
          backgroundColor: tokens.surfaceSubtle,
        }}
      >
        <View
          accessibilityLabel={`Currency ${currency || 'not set'}`}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: tokens.surfaceRaised,
          }}
        >
          <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: 'SpaceGrotesk_600SemiBold' }}>
            {currencySymbol(currency)} {currency}
          </Text>
        </View>
        {total !== undefined ? (
          <Text
            accessibilityLabel={`Amount ${total}, the sum of the items`}
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{ ...big, flexShrink: 1, color: tokens.foreground }}
          >
            {total}
          </Text>
        ) : (
          <TextInput
            accessibilityLabel={`Amount in ${currency || 'the group currency'}`}
            keyboardType="decimal-pad"
            inputMode="decimal"
            autoFocus={autoFocus}
            editable={!disabled}
            value={value}
            onChangeText={onChangeText}
            placeholder="0"
            placeholderTextColor={tokens.foregroundSubtle}
            selectionColor={tokens.primary}
            style={{
              ...big,
              minWidth: 32,
              maxWidth: '72%',
              flexShrink: 1,
              color: tokens.foreground,
              padding: 0,
              textAlign: 'left',
            }}
          />
        )}
      </View>
      {error ? <InlineError text={error} /> : null}
    </View>
  );
}

export function InlineError({ text }: { text: string }) {
  const { tokens } = useTheme();
  return (
    <Text
      accessibilityRole="alert"
      style={{ color: tokens.destructive, fontSize: 12, lineHeight: 16 }}
    >
      {text}
    </Text>
  );
}

/** Compact field: icon + short value; opens a picker. */
export function FieldChip({
  icon,
  value,
  placeholder,
  label,
  onPress,
  flagged = false,
  invalid = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  value?: string;
  placeholder: string;
  /** Accessible field name, e.g. "Category". */
  label: string;
  onPress?: () => void;
  flagged?: boolean;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? placeholder}`}
      accessibilityState={{ disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        maxWidth: '100%',
        minHeight: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingLeft: 10,
        paddingRight: 12,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: invalid
          ? tokens.destructive
          : flagged
            ? tokens.warning
            : pressed
              ? tokens.primary
              : tokens.borderSubtle,
        backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      {icon}
      <Text
        numberOfLines={1}
        style={{
          flexShrink: 1,
          fontSize: 14,
          lineHeight: 18,
          color: value ? tokens.foreground : tokens.foregroundMuted,
        }}
      >
        {value ?? placeholder}
      </Text>
    </Pressable>
  );
}

/** On/off chip with a check, e.g. "Default account". */
export function ToggleChip({
  label,
  value,
  onPress,
  icon,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onPress: () => void;
  icon?: React.ReactNode;
  disabled?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 36,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: value ? tokens.primary : tokens.borderSubtle,
        backgroundColor: value ? withAlpha(tokens.primary, 0.12) : tokens.surfaceSubtle,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {value ? <Check size={15} color={tokens.primary} /> : icon}
      <Text
        style={{ fontSize: 13, lineHeight: 17, color: value ? tokens.primary : tokens.foreground }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
}

export type QuickPickerOption = {
  id: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
};

/** Bottom sheet listing options; tapping one selects it and closes. */
export function PickerSheet({
  visible,
  title,
  options,
  selectedId,
  onSelect,
  onClose,
  empty,
  footer,
}: {
  visible: boolean;
  title: string;
  options: readonly QuickPickerOption[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  empty?: string;
  /** Extra action under the list, e.g. "New group". */
  footer?: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {options.length ? (
        <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled">
          {options.map((option, index) => {
            const selected = option.id === selectedId;
            return (
              <React.Fragment key={option.id || `none-${index}`}>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={
                    option.hint ? `${option.label}, ${option.hint}` : option.label
                  }
                  onPress={() => {
                    onSelect(option.id);
                    onClose();
                  }}
                  style={({ pressed }) => ({
                    minHeight: 52,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 4,
                    paddingVertical: 8,
                    backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
                  })}
                >
                  {option.icon ?? null}
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 15 }}>
                    {option.label}
                  </Text>
                  {option.hint ? (
                    <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
                      {option.hint}
                    </Text>
                  ) : null}
                  {selected ? <Check size={18} color={tokens.primary} /> : null}
                </Pressable>
                {index < options.length - 1 ? <Separator /> : null}
              </React.Fragment>
            );
          })}
        </ScrollView>
      ) : (
        <Typography variant="small" style={{ paddingVertical: 12 }}>
          {empty ?? 'Nothing to choose yet.'}
        </Typography>
      )}
      {footer ? <View style={{ paddingTop: 12 }}>{footer}</View> : null}
    </Sheet>
  );
}

/** Compact text + icon button that shares a row with its sibling (Attach / AI scan). */
export function QuickActionButton({
  label,
  icon,
  onPress,
  disabled = false,
  hint,
  tone,
}: {
  label: string;
  icon: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  /** Accessibility hint, e.g. why it is unavailable. */
  hint?: string;
  tone?: 'destructive';
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 42,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tone ? tokens[tone] : tokens.borderSubtle,
        backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      {icon}
      <Text
        numberOfLines={1}
        style={{ fontSize: 14, lineHeight: 18, color: tone ? tokens[tone] : tokens.foreground }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function PrimaryAction({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Button disabled={disabled} onPress={onPress} style={{ minHeight: 50 }}>
      {label}
    </Button>
  );
}

export type AttachSource = 'camera' | 'library' | 'files';

/** A file on the form: picked (pending upload) or already attached. */
export type QuickAttachment = {
  key: string;
  name: string;
  mimeType: string;
  /** Local preview (picked image) or download URL (attached). */
  previewUrl?: string | null;
  /** Download URL of an attached file. */
  url?: string | null;
  pending?: boolean;
};

/** Small removable thumbnails for attachments; images show a preview, other files an icon. */
export function AttachmentStrip({
  items,
  onRemove,
  onOpen,
}: {
  items: readonly QuickAttachment[];
  onRemove?: (key: string) => void;
  onOpen?: (item: QuickAttachment) => void;
}) {
  const { tokens } = useTheme();
  if (!items.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={{ flexDirection: 'row', gap: 8, paddingTop: 6, paddingRight: 6 }}>
        {items.map((item) => {
          const src = item.previewUrl ?? item.url;
          const image = item.mimeType.startsWith('image/') && Boolean(src);
          return (
            <View key={item.key}>
              <Pressable
                accessibilityRole={onOpen ? 'button' : undefined}
                accessibilityLabel={`${item.name}${item.pending ? ', not uploaded yet' : ''}`}
                disabled={!onOpen}
                onPress={() => onOpen?.(item)}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 12,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  borderWidth: 1,
                  borderColor: item.pending ? tokens.warning : tokens.borderSubtle,
                  backgroundColor: tokens.surfaceSubtle,
                }}
              >
                {image ? (
                  <Image
                    source={{ uri: src! }}
                    style={{ width: 56, height: 56 }}
                    resizeMode="cover"
                  />
                ) : (
                  <>
                    <FileText size={20} color={tokens.foregroundMuted} />
                    <Text numberOfLines={1} style={{ fontSize: 9, lineHeight: 11, maxWidth: 50 }}>
                      {item.name}
                    </Text>
                  </>
                )}
              </Pressable>
              {onRemove ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.name}`}
                  hitSlop={8}
                  onPress={() => onRemove(item.key)}
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: tokens.foreground,
                  }}
                >
                  <X size={12} color={tokens.background} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** "Attach" button plus its source sheet (camera / photos / files). */
export function AttachButton({
  onAttach,
  disabled = false,
  active = false,
  icon,
}: {
  onAttach: (source: AttachSource) => void;
  disabled?: boolean;
  /** Highlighted when files are attached. */
  active?: boolean;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}) {
  const { tokens } = useTheme();
  const [open, setOpen] = React.useState(false);
  const option = (
    source: AttachSource,
    label: string,
    Icon: React.ComponentType<{ size?: number; color?: string }>,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        setOpen(false);
        onAttach(source);
      }}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 72,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
      })}
    >
      <Icon size={22} color={tokens.foreground} />
      <Typography variant="label">{label}</Typography>
    </Pressable>
  );
  return (
    <>
      <ExtraTile
        label="Attach"
        icon={icon}
        active={active}
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
      <Sheet visible={open} title="Attach" onClose={() => setOpen(false)}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {option('camera', 'Camera', Camera)}
          {option('library', 'Photos', ImageUp)}
          {option('files', 'Files', FolderOpen)}
        </View>
      </Sheet>
    </>
  );
}

/** Row of equal-width extra tiles (Attach, Notes, Merchant, Items, More). */
export function ExtraTiles({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', gap: 6 }}>{children}</View>;
}

/** Equal-width tile: tinted icon square above a short label (like the Home shortcuts). */
export function ExtraTile({
  label,
  icon: Icon,
  active = false,
  disabled = false,
  tone,
  onPress,
}: {
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
  /** Open, or has a value. */
  active?: boolean;
  disabled?: boolean;
  tone?: 'warning';
  onPress?: () => void;
}) {
  const { tokens } = useTheme();
  const accent = tone ? tokens[tone] : tokens.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 0,
        alignItems: 'center',
        gap: 5,
        padding: 9,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: active || tone ? accent : tokens.border,
        backgroundColor: active
          ? withAlpha(accent, 0.08)
          : pressed
            ? tokens.surfaceSubtle
            : tokens.card,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 10,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: withAlpha(accent, active ? 0.22 : 0.12),
        }}
      >
        <Icon size={16} color={accent} />
      </View>
      <Text numberOfLines={1} style={{ color: tokens.foreground, fontSize: 11 }}>
        {label}
      </Text>
    </Pressable>
  );
}
