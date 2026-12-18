'use client';

import React, { useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { mergeIds, useFieldContext, type InputProps } from './fields';

export type SearchFieldProps = Omit<InputProps, 'type' | 'className' | 'style'> & {
  /** Class name applied to the outer search field container. */
  className?: string;
  /** Class name applied to the underlying `<input type="search">` element. */
  inputClassName?: string;
  /** Inline styles applied to the outer search field container. */
  style?: React.CSSProperties;
  /** Optional custom leading icon (defaults to Lucide `Search`). */
  icon?: React.ReactNode;
  /** Size in pixels for the default leading search icon. */
  iconSize?: number;
  /** Called when the clear button is activated. Falls back to `onChangeText?.('')`. */
  onClear?: () => void;
  /** Whether to render the clear button when the field has text. Defaults to `true`. */
  clearable?: boolean;
  /** Accessible label for the clear button. Defaults to `"Clear search"`. */
  clearLabel?: string;
};

export function SearchField({
  id,
  error = false,
  className,
  inputClassName,
  style,
  icon,
  iconSize = 17,
  onClear,
  clearable = true,
  clearLabel = 'Clear search',
  value,
  defaultValue,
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
  disabled,
  ...props
}: SearchFieldProps) {
  const field = useFieldContext();
  const isError = Boolean(error || field?.invalid);
  const resolvedAriaDescribedBy = mergeIds(field?.describedBy, ariaDescribedBy);
  const inputRef = useRef<HTMLInputElement>(null);
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() =>
    defaultValue !== undefined ? String(defaultValue) : '',
  );
  const currentValue = isControlled ? String(value ?? '') : uncontrolledValue;
  const showClear = clearable && !disabled && currentValue.length > 0;

  const handleChange: React.ChangeEventHandler<HTMLInputElement> = (event) => {
    if (!isControlled) {
      setUncontrolledValue(event.currentTarget.value);
    }
    onChange?.(event);
    onChangeText?.(event.currentTarget.value);
  };

  const handleClear = () => {
    if (!isControlled) {
      setUncontrolledValue('');
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
    if (onClear) {
      onClear();
    } else {
      onChangeText?.('');
    }
    inputRef.current?.focus();
  };

  return (
    <div
      className={['finapp-search-field', isError && 'is-error', className]
        .filter(Boolean)
        .join(' ')}
      style={style}
      data-error={isError ? 'true' : undefined}
      data-disabled={disabled ? 'true' : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          inputRef.current?.focus();
        }
      }}
    >
      <span className="finapp-search-field__icon" aria-hidden="true">
        {icon ?? <Search size={iconSize} aria-hidden="true" />}
      </span>
      <input
        {...props}
        ref={inputRef}
        id={id ?? field?.id}
        type="search"
        value={isControlled ? value : uncontrolledValue}
        onChange={handleChange}
        disabled={disabled}
        role={accessibilityRole ?? role}
        aria-label={accessibilityLabel ?? ariaLabel}
        aria-description={accessibilityHint ?? ariaDescription}
        aria-describedby={resolvedAriaDescribedBy}
        aria-invalid={ariaInvalid ?? (isError || undefined)}
        className={['finapp-search-field__input', inputClassName].filter(Boolean).join(' ')}
      />
      {showClear ? (
        <button
          type="button"
          className="finapp-search-field__clear"
          aria-label={clearLabel}
          onClick={handleClear}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
