'use client';

/**
 * Compact building blocks shared by the web transaction and group expense forms. The native twin
 * in `../native/QuickForm.tsx` has the same names and props.
 */
import React, { useId } from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  FileText,
  UsersRound,
  X,
} from 'lucide-react';
import { Button, IconButton, Sheet } from '@finapp/ui/web';
import s from './QuickForm.module.css';
import type { AttachSource, QuickAttachment, QuickType } from '../types';

export type { AttachSource, QuickAttachment, QuickType };

const typeMeta: Record<QuickType, { label: string; Icon: typeof ArrowDownRight }> = {
  expense: { label: 'Expense', Icon: ArrowDownRight },
  income: { label: 'Income', Icon: ArrowUpRight },
  transfer: { label: 'Transfer', Icon: ArrowLeftRight },
  split: { label: 'Split', Icon: UsersRound },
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

/** Form frame: header, body and an always visible (sticky) primary action. */
export function QuickFormLayout({
  header,
  children,
  footer,
  onSubmit,
}: {
  header: React.ReactNode;
  children: React.ReactNode;
  footer: React.ReactNode;
  onSubmit?: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <div className={s.page}>
      {header}
      <form
        className={s.body}
        onSubmit={onSubmit ?? ((event) => event.preventDefault())}
        noValidate
      >
        {children}
        <div style={{ flex: '0 0 auto', marginTop: 'auto' }} />
        <footer className={s.footer}>{footer}</footer>
      </form>
    </div>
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
  label: string;
  onPress?: () => void;
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  tone?: 'warning' | 'destructive';
}) {
  return (
    <button
      type="button"
      className={s.iconButton}
      aria-label={label}
      title={label}
      aria-pressed={active}
      data-active={active || undefined}
      data-tone={tone}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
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
  action?: React.ReactNode;
}) {
  return (
    <header className={s.header}>
      <button
        type="button"
        className={`${s.iconButton} ${s.close}`}
        aria-label={closeLabel}
        title={closeLabel}
        onClick={onClose}
      >
        <X size={22} aria-hidden />
      </button>
      <h1 className={s.title}>{title}</h1>
      {action}
    </header>
  );
}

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
  return (
    <div className={s.segment} role="radiogroup" aria-label="Type">
      {types.map((type) => {
        const { label, Icon } = typeMeta[type];
        return (
          <button
            key={type}
            type="button"
            role="radio"
            aria-checked={type === value}
            data-type={type}
            className={s.segmentItem}
            disabled={disabled}
            onClick={() => onChange(type)}
          >
            <Icon size={16} aria-hidden />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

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
  total?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  flagged?: boolean;
  error?: string;
}) {
  const errorId = useId();
  return (
    <div className={s.amountWrap}>
      <label
        className={s.amount}
        data-flagged={flagged || undefined}
        data-invalid={error ? '' : undefined}
      >
        <span className={s.currency} aria-label={`Currency ${currency || 'not set'}`}>
          {currencySymbol(currency)} {currency}
        </span>
        {total !== undefined ? (
          <output className={s.amountTotal} aria-label={`Amount ${total}, the sum of the items`}>
            {total}
          </output>
        ) : (
          <input
            className={s.amountInput}
            aria-label={`Amount in ${currency || 'the group currency'}`}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? errorId : undefined}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            autoFocus={autoFocus}
            disabled={disabled}
            value={value}
            style={{ width: `${Math.max(1, value.length) + 0.6}ch` }}
            onChange={(event) => onChangeText(event.currentTarget.value)}
          />
        )}
      </label>
      {error ? <InlineError id={errorId} text={error} /> : null}
    </div>
  );
}

export function InlineError({ id, text }: { id?: string; text: string }) {
  return (
    <p id={id} role="alert" className={s.error}>
      {text}
    </p>
  );
}

export function FieldChip({
  icon,
  value,
  placeholder,
  label,
  onPress,
  flagged = false,
  invalid = false,
  disabled = false,
  describedBy,
  'aria-describedby': ariaDescribedBy,
}: {
  icon: React.ReactNode;
  value?: string;
  placeholder: string;
  label: string;
  onPress?: () => void;
  flagged?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  'aria-describedby'?: string;
}) {
  const resolvedDescribedBy = [describedBy, ariaDescribedBy].filter(Boolean).join(' ') || undefined;
  return (
    <button
      type="button"
      className={s.chip}
      aria-label={`${label}: ${value ?? placeholder}`}
      aria-describedby={resolvedDescribedBy}
      title={label}
      data-empty={value ? undefined : ''}
      data-flagged={flagged || undefined}
      data-invalid={invalid || undefined}
      disabled={disabled || !onPress}
      onClick={onPress}
    >
      {icon}
      <span>{value ?? placeholder}</span>
    </button>
  );
}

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
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      className={s.chip}
      disabled={disabled}
      onClick={onPress}
    >
      {value ? <Check size={15} aria-hidden /> : icon}
      <span>{label}</span>
    </button>
  );
}

export function ChipRow({ children }: { children: React.ReactNode }) {
  return <div className={s.chips}>{children}</div>;
}

export type QuickPickerOption = {
  id: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
};

export function PickerSheet({
  visible,
  title,
  options,
  selectedId,
  onSelect,
  onClose,
  empty,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  options: readonly QuickPickerOption[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  empty?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {options.length ? (
        <div className={s.list} role="radiogroup" aria-label={title}>
          {options.map((option, index) => (
            <button
              key={option.id || `none-${index}`}
              type="button"
              role="radio"
              aria-checked={option.id === selectedId}
              className={s.option}
              onClick={() => {
                onSelect(option.id);
                onClose();
              }}
            >
              {option.icon ?? null}
              <span>{option.label}</span>
              {option.hint ? <small>{option.hint}</small> : null}
              {option.id === selectedId ? <Check size={18} aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : (
        <p className={s.muted}>{empty ?? 'Nothing to choose yet.'}</p>
      )}
      {children}
      {footer ? <div className={s.sheetActions}>{footer}</div> : null}
    </Sheet>
  );
}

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
  hint?: string;
  tone?: 'destructive';
}) {
  return (
    <button
      type="button"
      className={s.action}
      title={hint}
      data-tone={tone}
      disabled={disabled || !onPress}
      onClick={onPress}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function PrimaryAction({
  label,
  onPress,
  disabled = false,
  submit = false,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  /** Submits the surrounding form instead of calling `onPress`. */
  submit?: boolean;
}) {
  return (
    <Button
      type={submit ? 'submit' : 'button'}
      disabled={disabled}
      onPress={submit ? undefined : onPress}
      style={{ width: '100%', minHeight: 50 }}
    >
      {label}
    </Button>
  );
}

export function AttachmentStrip({
  items,
  onRemove,
  onOpen,
}: {
  items: readonly QuickAttachment[];
  onRemove?: (key: string) => void;
  onOpen?: (item: QuickAttachment) => void;
}) {
  if (!items.length) return null;
  return (
    <div className={s.thumbs}>
      {items.map((item) => {
        const src = item.previewUrl ?? item.url;
        const image = item.mimeType.startsWith('image/') && Boolean(src);
        return (
          <div className={s.thumbWrap} key={item.key}>
            <button
              type="button"
              className={s.thumb}
              data-pending={item.pending || undefined}
              aria-label={`${item.name}${item.pending ? ', not uploaded yet' : ''}`}
              title={item.name}
              disabled={!onOpen}
              onClick={() => onOpen?.(item)}
            >
              {image ? (
                <img src={src!} alt="" />
              ) : (
                <>
                  <FileText size={20} aria-hidden />
                  <span>{item.name}</span>
                </>
              )}
            </button>
            {onRemove ? (
              <IconButton
                size="compact-icon"
                variant="ghost"
                className={s.thumbRemove}
                label={`Remove ${item.name}`}
                onClick={() => onRemove(item.key)}
              >
                <X size={12} aria-hidden />
              </IconButton>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** "Attach" tile; the app opens its file picker in `onAttach`. */
export function AttachButton({
  onAttach,
  disabled = false,
  active = false,
  icon,
}: {
  onAttach: (source: AttachSource) => void;
  disabled?: boolean;
  active?: boolean;
  icon: React.ComponentType<{ size?: number }>;
}) {
  return (
    <ExtraTile
      label="Attach"
      icon={icon}
      active={active}
      disabled={disabled}
      onPress={() => onAttach('files')}
    />
  );
}

export function ExtraTiles({ children }: { children: React.ReactNode }) {
  return <div className={s.tiles}>{children}</div>;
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
  icon: React.ComponentType<{ size?: number }>;
  active?: boolean;
  disabled?: boolean;
  tone?: 'warning';
  onPress?: () => void;
}) {
  return (
    <button
      type="button"
      className={s.tile}
      aria-pressed={active}
      data-active={active || undefined}
      data-tone={tone}
      disabled={disabled || !onPress}
      onClick={onPress}
    >
      <span className={s.tileIcon}>
        <Icon size={16} />
      </span>
      <span className={s.tileLabel}>{label}</span>
    </button>
  );
}

export const quickFormStyles = s;
