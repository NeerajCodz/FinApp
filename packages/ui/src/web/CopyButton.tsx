'use client';

import React from 'react';
import { Button, type ButtonProps } from './button';
import { LiveRegion } from './LiveRegion';

export type CopyStatus = 'idle' | 'copied' | 'failed';

export type UseCopyStatusOptions = {
  /** Milliseconds before resetting copied/failed status back to idle. */
  resetMs?: number;
  /** Optional label used to compose the default success announcement. */
  label?: string;
  /** Screen reader announcement when copy succeeds. */
  copiedMessage?: string;
  /** Screen reader announcement when copy fails. */
  failedMessage?: string;
  /** Optional callback invoked after a successful copy. */
  onCopied?: () => void;
  /** Optional callback invoked if copying fails. */
  onError?: (error: unknown) => void;
};

export type UseCopyStatusResult = {
  status: CopyStatus;
  copied: boolean;
  /** Status message suitable for rendering inside a mounted LiveRegion. */
  message: string;
  copy: (value: string) => Promise<boolean>;
  reset: () => void;
};

const DEFAULT_RESET_MS = 2000;
const DEFAULT_FAILED_MESSAGE = 'Copy failed. Select and copy the text manually.';

export function formatCopyStatusMessage(
  status: CopyStatus,
  options?: Pick<UseCopyStatusOptions, 'label' | 'copiedMessage' | 'failedMessage'>,
): string {
  if (status === 'copied') {
    if (options?.copiedMessage) return options.copiedMessage;
    return options?.label && options.label.toLowerCase() !== 'copy'
      ? `${options.label} copied to clipboard.`
      : 'Copied to clipboard.';
  }
  if (status === 'failed') {
    return options?.failedMessage ?? DEFAULT_FAILED_MESSAGE;
  }
  return '';
}

/**
 * Manages clipboard copy state, screen-reader announcement text, and automatic timer cleanup.
 */
export function useCopyStatus(options: UseCopyStatusOptions = {}): UseCopyStatusResult {
  const {
    resetMs = DEFAULT_RESET_MS,
    label,
    copiedMessage,
    failedMessage,
    onCopied,
    onError,
  } = options;
  const [status, setStatus] = React.useState<CopyStatus>('idle');
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  }, []);

  React.useEffect(() => clearTimer, [clearTimer]);

  const reset = React.useCallback(() => {
    clearTimer();
    setStatus('idle');
  }, [clearTimer]);

  const copy = React.useCallback(
    async (value: string): Promise<boolean> => {
      clearTimer();
      let ok = false;
      try {
        if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
          throw new Error('Clipboard API unavailable');
        }
        await navigator.clipboard.writeText(value);
        setStatus('copied');
        ok = true;
        onCopied?.();
      } catch (error) {
        setStatus('failed');
        onError?.(error);
      }
      if (resetMs > 0) {
        timerRef.current = setTimeout(() => {
          timerRef.current = undefined;
          setStatus('idle');
        }, resetMs);
      }
      return ok;
    },
    [clearTimer, onCopied, onError, resetMs],
  );

  const message = formatCopyStatusMessage(status, { label, copiedMessage, failedMessage });

  return {
    status,
    copied: status === 'copied',
    message,
    copy,
    reset,
  };
}

export type CopyButtonProps = Omit<ButtonProps, 'children' | 'onClick' | 'onPress'> & {
  /** Text written to the clipboard when activated. */
  value: string;
  /** Visible idle label and default stable accessible name. */
  label?: string;
  /** Visible label shown briefly after copying succeeds. */
  copiedLabel?: string;
  /** Screen reader announcement when copy succeeds. */
  copiedMessage?: string;
  /** Screen reader announcement when copy fails. */
  failedMessage?: string;
  /** Milliseconds before resetting copied state back to idle. */
  resetMs?: number;
  /** Optional leading icon rendered in the idle state. */
  icon?: React.ReactNode;
  /** Optional leading icon rendered in the copied state (falls back to `icon`). */
  copiedIcon?: React.ReactNode;
  /** Optional callback invoked after a successful copy. */
  onCopied?: () => void;
  /** Optional callback invoked if copying fails. */
  onError?: (error: unknown) => void;
};

/**
 * Accessible copy-to-clipboard button that keeps its accessible name stable when visual text
 * changes to "Copied" and announces success or failure via a mounted polite LiveRegion.
 */
export function CopyButton({
  value,
  label = 'Copy',
  copiedLabel = 'Copied',
  copiedMessage,
  failedMessage,
  resetMs = DEFAULT_RESET_MS,
  icon,
  copiedIcon,
  variant = 'outline',
  size = 'sm',
  accessibilityLabel,
  'aria-label': ariaLabel,
  onCopied,
  onError,
  ...props
}: CopyButtonProps) {
  const { copied, message, copy } = useCopyStatus({
    resetMs,
    label,
    copiedMessage,
    failedMessage,
    onCopied,
    onError,
  });

  const stableLabel = accessibilityLabel ?? ariaLabel ?? label;

  return (
    <>
      <Button
        {...props}
        variant={variant}
        size={size}
        aria-label={stableLabel}
        onPress={() => {
          void copy(value);
        }}
      >
        {copied ? (copiedIcon ?? icon) : icon}
        {copied ? copiedLabel : label}
      </Button>
      <LiveRegion as="span" visuallyHidden>
        {message}
      </LiveRegion>
    </>
  );
}
