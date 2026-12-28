import React from 'react';
import type { MoneySize } from '../transactionTypes';

/** Existing FinApp typography for a formatted amount; no app aliases or data requests. */
export function MoneyDisplay({
  formatted,
  size = 'body',
  hidden = false,
  emphasize = false,
  color,
}: {
  formatted: string;
  size?: MoneySize;
  hidden?: boolean;
  emphasize?: boolean;
  color?: string;
}) {
  const sizeStyle =
    size === 'hero'
      ? { fontSize: 48, lineHeight: '52px', letterSpacing: -2 }
      : size === 'display'
        ? { fontSize: 30, lineHeight: '34px', letterSpacing: -0.9 }
        : { fontSize: 15, lineHeight: '20px', letterSpacing: -0.1 };
  return (
    <span
      style={{
        color: color ?? (emphasize ? 'var(--finapp-primary)' : 'var(--finapp-foreground)'),
        fontFamily: 'var(--finapp-font-sans)',
        fontSize: sizeStyle.fontSize,
        lineHeight: sizeStyle.lineHeight,
        letterSpacing: sizeStyle.letterSpacing,
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {hidden ? (
        <>
          <span aria-hidden="true">{formatted}</span>
          <span className="finapp-sr-only">Balance hidden</span>
        </>
      ) : (
        formatted
      )}
    </span>
  );
}

