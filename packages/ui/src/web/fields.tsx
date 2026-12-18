'use client';

import React, { createContext, useContext, useId } from 'react';
import { resolveAvatarAsset } from '../avatar-assets.web';
import { Heading, type HeadingLevel } from './typography';

export type FieldContextValue = {
  id: string;
  descriptionId?: string;
  errorId?: string;
  describedBy?: string;
  invalid: boolean;
};

const FieldContext = createContext<FieldContextValue | null>(null);

export function useFieldContext(): FieldContextValue | null {
  return useContext(FieldContext);
}

export function mergeIds(...values: Array<string | undefined | false>): string | undefined {
  const tokens: string[] = [];
  for (const value of values) {
    if (!value) continue;
    for (const token of value.split(/\s+/)) {
      if (token && !tokens.includes(token)) tokens.push(token);
    }
  }
  return tokens.length > 0 ? tokens.join(' ') : undefined;
}

export type FormMessageVariant = 'error' | 'status';

export type FormMessageProps = React.HTMLAttributes<HTMLParagraphElement> & {
  variant?: FormMessageVariant;
};

export function FormMessage({
  variant = 'error',
  role,
  className,
  children,
  ...props
}: FormMessageProps) {
  const isEmpty =
    children === undefined ||
    children === null ||
    children === false ||
    (typeof children === 'string' && children.trim() === '');

  return (
    <p
      {...props}
      role={role ?? (variant === 'error' ? 'alert' : 'status')}
      className={['finapp-form-message', `finapp-form-message--${variant}`, className]
        .filter(Boolean)
        .join(' ')}
    >
      {isEmpty ? null : children}
    </p>
  );
}

export type FieldProps = React.HTMLAttributes<HTMLDivElement> & {
  id?: string;
  label?: React.ReactNode;
  helperText?: React.ReactNode;
  error?: React.ReactNode;
  invalid?: boolean;
  describedBy?: string;
  helperClassName?: string;
  errorClassName?: string;
};

export function Field({
  id,
  label,
  helperText,
  error,
  invalid,
  describedBy,
  helperClassName,
  errorClassName,
  className,
  children,
  ...props
}: FieldProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const descriptionId = `${controlId}-description`;
  const errorId = `${controlId}-error`;
  const hasDescription =
    helperText !== undefined &&
    helperText !== null &&
    helperText !== false &&
    (typeof helperText !== 'string' || helperText.trim() !== '');
  const hasError =
    error !== undefined &&
    error !== null &&
    error !== false &&
    (typeof error !== 'string' || error.trim() !== '');
  const isInvalid = Boolean(invalid || hasError);
  const contextDescribedBy = mergeIds(
    hasDescription && descriptionId,
    hasError && errorId,
    describedBy,
  );

  return (
    <FieldContext.Provider
      value={{
        id: controlId,
        descriptionId: hasDescription ? descriptionId : undefined,
        errorId: hasError ? errorId : undefined,
        describedBy: contextDescribedBy,
        invalid: isInvalid,
      }}
    >
      <div {...props} className={['finapp-field', className].filter(Boolean).join(' ')}>
        {label !== undefined && label !== null && label !== false ? (
          <Label htmlFor={controlId}>{label}</Label>
        ) : null}
        {children}
        {hasDescription ? (
          <p
            id={descriptionId}
            className={['finapp-field__helper', helperClassName].filter(Boolean).join(' ')}
          >
            {helperText}
          </p>
        ) : null}
        {error !== undefined ? (
          <FormMessage id={errorId} variant="error" className={errorClassName}>
            {error}
          </FormMessage>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  error?: boolean;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  onChangeText?: (value: string) => void;
  accessibilityLabel?: string;
  accessibilityRole?: React.AriaRole;
  accessibilityHint?: string;
};

export function Input({
  id,
  error = false,
  className,
  onChange,
  onChangeText,
  accessibilityLabel,
  accessibilityRole,
  accessibilityHint,
  'aria-label': ariaLabel,
  role,
  'aria-description': ariaDescription,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...props
}: InputProps) {
  const field = useFieldContext();
  const isError = Boolean(error || field?.invalid);
  const resolvedAriaDescribedBy = mergeIds(field?.describedBy, ariaDescribedBy);
  const handleChange: React.ChangeEventHandler<HTMLInputElement> = (event) => {
    onChange?.(event);
    onChangeText?.(event.currentTarget.value);
  };
  return (
    <input
      {...props}
      id={id ?? field?.id}
      onChange={handleChange}
      role={accessibilityRole ?? role}
      aria-label={accessibilityLabel ?? ariaLabel}
      aria-description={accessibilityHint ?? ariaDescription}
      aria-describedby={resolvedAriaDescribedBy}
      aria-invalid={ariaInvalid ?? (isError || undefined)}
      className={['finapp-input', isError && 'is-error', className].filter(Boolean).join(' ')}
    />
  );
}

export function Label({
  htmlFor,
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  const field = useFieldContext();
  return (
    <label
      htmlFor={htmlFor ?? field?.id}
      className={['finapp-label', className].filter(Boolean).join(' ')}
      {...props}
    />
  );
}

export function Badge({
  children,
  variant = 'default',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: 'default' | 'success' | 'danger' | 'neutral';
}) {
  return (
    <span
      {...props}
      className={['finapp-badge', `finapp-badge--${variant}`, className].filter(Boolean).join(' ')}
    >
      {children}
    </span>
  );
}

export function Avatar({
  initials,
  label,
  size = 42,
  className,
  imageUrl,
  avatarId,
}: {
  initials: string;
  label?: string;
  size?: number;
  className?: string;
  imageUrl?: string | null;
  avatarId?: string;
}) {
  const imageSource = resolveAvatarAsset(avatarId, size) ?? imageUrl;
  return (
    <span
      role="img"
      aria-label={label ?? initials}
      className={['finapp-avatar', className].filter(Boolean).join(' ')}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.32,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {imageSource ? (
        <img
          src={imageSource}
          alt=""
          aria-hidden="true"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        initials.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}

export type SectionHeaderProps = {
  title: string;
  action?: React.ReactNode;
  level?: HeadingLevel;
  className?: string;
};

export function SectionHeader({ title, action, level = 2, className }: SectionHeaderProps) {
  return (
    <header className={['finapp-section-header', className].filter(Boolean).join(' ')}>
      <Heading level={level} variant="heading">
        {title}
      </Heading>
      {action}
    </header>
  );
}

export function Separator(props: React.HTMLAttributes<HTMLHRElement>) {
  return (
    <hr {...props} className={['finapp-separator', props.className].filter(Boolean).join(' ')} />
  );
}

export type ProgressProps = Omit<
  React.HTMLAttributes<HTMLDivElement>,
  'aria-label' | 'aria-labelledby'
> & {
  value: number;
  color?: string;
  height?: number;
} & (
    | { label: string; 'aria-label'?: string; 'aria-labelledby'?: string }
    | { label?: string; 'aria-label': string; 'aria-labelledby'?: string }
    | { label?: string; 'aria-label'?: string; 'aria-labelledby': string }
  );

export function Progress({
  value,
  color,
  height = 6,
  className,
  label,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ...props
}: ProgressProps) {
  const normalized = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      {...props}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={normalized}
      aria-label={ariaLabel ?? label}
      aria-labelledby={ariaLabelledBy}
      className={['finapp-progress', className].filter(Boolean).join(' ')}
      style={{ height, ...props.style }}
    >
      <span
        className="finapp-progress__fill"
        style={{ width: `${normalized}%`, backgroundColor: color ?? 'var(--finapp-foreground)' }}
      />
    </div>
  );
}
