/** Existing legacy local transaction-minor coercion, not authoritative
 * REST amount validation. Kept independent of forms, React and providers. */
export function asTransactionMinor(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}
