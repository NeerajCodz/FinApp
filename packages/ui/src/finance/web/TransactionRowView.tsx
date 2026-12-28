import React, { type ReactNode } from 'react';
import type { ThemeTokens } from '../../tokens';
import type { TransactionType } from '../transactionTypes';

export function transactionAmountColor(
  type: TransactionType | null,
  tokens: Pick<ThemeTokens, 'expense' | 'income' | 'transfer' | 'foreground'>,
): string {
  return type === 'expense'
    ? tokens.expense
    : type === 'income' || type === 'refund'
      ? tokens.income
      : type === null
        ? tokens.foreground
        : tokens.transfer;
}


export type TransactionRowViewProps = {
  title: string;
  date?: string;
  mutedColor: string;
  categoryControl: ReactNode;
  amount: ReactNode;
  supplementaryDetails: string;
  onPress?: () => void;
  layout?: 'dashboard' | 'widget';
  metadata?: string;
};

const srOnly: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** The original Activity/Home transaction row layout, shared by the normal widget. */
export function TransactionRowView({
  title,
  date,
  mutedColor,
  categoryControl,
  amount,
  supplementaryDetails,
  onPress,
  layout = 'dashboard',
  metadata,
}: TransactionRowViewProps) {
  const widget = layout === 'widget';
  const rowStyle: React.CSSProperties = {
    display: 'flex',
    width: '100%',
    minHeight: 56,
    alignItems: widget ? 'flex-start' : 'center',
    gap: 10,
    color: 'inherit',
    font: 'inherit',
    textAlign: 'left',
  };
  const mainStyle: React.CSSProperties = {
    display: 'flex',
    minWidth: 0,
    flex: 1,
    alignSelf: 'stretch',
    minHeight: 'var(--finapp-target-min, 24px)',
    alignItems: 'center',
    gap: 10,
    border: 0,
    padding: 0,
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    textAlign: 'left',
    textDecoration: 'none',
    ...(widget ? { flexWrap: 'wrap', gap: 4 } : {}),
  };
  const info = (
    <>
      <span
        style={{
          minWidth: 0,
          flex: 1,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: 15,
          lineHeight: '20px',
          ...(widget
            ? { flexBasis: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere' }
            : {}),
        }}
      >
        {title}
      </span>
      <time
        style={{
          flexShrink: 0,
          color: mutedColor,
          fontSize: 12,
          whiteSpace: widget ? 'normal' : 'nowrap',
          maxWidth: widget ? '100%' : undefined,
          overflowWrap: widget ? 'anywhere' : undefined,
        }}
      >
        {date ?? 'Date unavailable'}
      </time>
      {widget ? (
        <span
          style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere', marginLeft: 'auto' }}
        >
          {amount}
        </span>
      ) : (
        amount
      )}
      {widget && metadata ? (
        <small
          style={{
            flexBasis: '100%',
            minWidth: 0,
            color: mutedColor,
            fontSize: 12,
            overflowWrap: 'anywhere',
          }}
        >
          {metadata}
        </small>
      ) : null}
    </>
  );
  const descriptionId = React.useId();
  return (
    <div style={{ ...rowStyle, position: 'relative' }}>
      <span style={{ display: 'inline-flex', flex: '0 0 40px' }}>{categoryControl}</span>
      {onPress ? (
        <>
          <button
            type="button"
            aria-describedby={widget ? undefined : descriptionId}
            onClick={onPress}
            style={{ ...mainStyle, cursor: 'pointer' }}
          >
            {info}
          </button>
          {widget ? null : (
            <span id={descriptionId} className="finapp-sr-only" style={srOnly}>
              {supplementaryDetails}
            </span>
          )}
        </>
      ) : (
        <div style={mainStyle}>{info}</div>
      )}
    </div>
  );
}
