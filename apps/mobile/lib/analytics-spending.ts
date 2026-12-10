export function spendingContribution(type: string, amountMinor: bigint): bigint {
  if (type === 'expense') return amountMinor;
  if (type === 'refund') return -amountMinor;
  return 0n;
}
