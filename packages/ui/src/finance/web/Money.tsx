'use client';

import React from 'react';
import { formatMinor } from '@convex/shared/money';
import { signedMinor } from '../money';
import { MoneyDisplay } from './MoneyDisplay';
import type { MoneySize, TransactionType } from '../types';

export function Money({
  amountMinor,
  currency,
  type = 'income',
  size = 'body',
  hidden = false,
  emphasize = false,
  color,
}: {
  amountMinor: bigint;
  currency: string;
  type?: TransactionType;
  size?: MoneySize;
  hidden?: boolean;
  emphasize?: boolean;
  color?: string;
}) {
  const amount = signedMinor(amountMinor, type);
  const formatted = hidden
    ? `${currency === 'INR' ? '₹' : ''}••••••`
    : formatMinor(amount, currency);
  return (
    <MoneyDisplay
      formatted={formatted}
      size={size}
      hidden={hidden}
      emphasize={emphasize}
      color={color}
    />
  );
}

export function MoneyText(props: {
  amountMinor: bigint;
  currency: string;
  type?: TransactionType;
}) {
  return <Money {...props} />;
}
