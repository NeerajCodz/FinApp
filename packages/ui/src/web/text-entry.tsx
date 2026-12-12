'use client';

import React, { useRef } from 'react';
import { mergeIds, useFieldContext } from './fields';

export type TextareaProps = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & {
  onChange?: React.ChangeEventHandler<HTMLTextAreaElement>;
  onChangeText?: (value: string) => void;
  error?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: React.AriaRole;
  accessibilityHint?: string;
};

export function Textarea({
  id,
  onChange,
  onChangeText,
  error = false,
  className,
  accessibilityLabel,
  accessibilityRole,
  accessibilityHint,
  'aria-label': ariaLabel,
  role,
  'aria-description': ariaDescription,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...props
}: TextareaProps) {
  const field = useFieldContext();
  const isError = Boolean(error || field?.invalid);
  const resolvedAriaDescribedBy = mergeIds(field?.describedBy, ariaDescribedBy);
  const handleChange: React.ChangeEventHandler<HTMLTextAreaElement> = (event) => {
    onChange?.(event);
    onChangeText?.(event.currentTarget.value);
  };
  return (
    <textarea
      {...props}
      id={id ?? field?.id}
      onChange={handleChange}
      role={accessibilityRole ?? role}
      aria-label={accessibilityLabel ?? ariaLabel}
      aria-description={accessibilityHint ?? ariaDescription}
      aria-describedby={resolvedAriaDescribedBy}
      aria-invalid={ariaInvalid ?? (isError || undefined)}
      className={['finapp-input', 'finapp-textarea', isError && 'is-error', className]
        .filter(Boolean)
        .join(' ')}
    />
  );
}

export type InputOTPProps = {
  value: string;
  onChangeText: (value: string) => void;
  length?: number;
  className?: string;
  label?: string;
  id?: string;
  error?: boolean;
  'aria-label'?: string;
  'aria-invalid'?: React.AriaAttributes['aria-invalid'];
  'aria-describedby'?: string;
  'aria-labelledby'?: string;
};

export function InputOTP({
  value,
  onChangeText,
  length = 6,
  className,
  label,
  id,
  error = false,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'aria-labelledby': ariaLabelledBy,
}: InputOTPProps) {
  const field = useFieldContext();
  const resolvedId = id ?? field?.id;
  const isError = Boolean(error || field?.invalid);
  const resolvedAriaInvalid = ariaInvalid ?? (isError || undefined);
  const resolvedAriaDescribedBy = mergeIds(field?.describedBy, ariaDescribedBy);
  const resolvedAriaLabel =
    ariaLabel ?? label ?? (resolvedId || ariaLabelledBy ? undefined : 'One-time password');
  const digits = value.replace(/\D/g, '').slice(0, length);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className={['finapp-otp', isError && 'is-error', className].filter(Boolean).join(' ')}>
      <div
        className="finapp-otp__cells"
        aria-hidden="true"
        onClick={() => inputRef.current?.focus()}
      >
        {Array.from({ length }, (_, index) => (
          <span className="finapp-otp__cell" key={index}>
            {digits[index] ?? ''}
          </span>
        ))}
      </div>
      <input
        ref={inputRef}
        id={resolvedId}
        className="finapp-otp__input"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        aria-label={resolvedAriaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={resolvedAriaDescribedBy}
        aria-invalid={resolvedAriaInvalid}
        value={digits}
        maxLength={length}
        onChange={(event) =>
          onChangeText(event.currentTarget.value.replace(/\D/g, '').slice(0, length))
        }
      />
    </div>
  );
}
