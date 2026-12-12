import { formatMinor, parseMinor } from '@convex/shared/money';
export { formatMinor, minorDigits, parseMinor } from '@convex/shared/money';

export function formatMinorSafe(value: bigint | null | undefined, currency: string): string {
  if (value === null || value === undefined) return '—';
  try {
    return formatMinor(value, currency);
  } catch {
    return value.toString();
  }
}

export function signedMinor(
  amount: bigint,
  type: 'expense' | 'income' | 'transfer' | 'refund' | 'adjustment',
): bigint {
  return type === 'expense' ? -amount : amount;
}

export function minorToDecimal(amount: bigint, currency: string): string {
  const scale = parseMinor('1', currency);
  const digits = scale.toString().length - 1;
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  return `${negative ? '-' : ''}${absolute / scale}${digits ? `.${String(absolute % scale).padStart(digits, '0')}` : ''}`;
}
