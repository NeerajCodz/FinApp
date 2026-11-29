import React from 'react';
import type { CatalogEntry } from '@/lib/catalog';
import { getMaturityMeta, resolveMaturity, type MaturityLevel } from '@/lib/maturity';

export function MaturityBadge({
  entry,
  level,
}: {
  entry?: Pick<CatalogEntry, 'slug' | 'exports' | 'native'>;
  level?: MaturityLevel;
}) {
  const meta = level ? getMaturityMeta(level) : entry ? resolveMaturity(entry) : null;
  if (!meta) return null;
  return (
    <span
      className="sc-maturity"
      style={{ '--sc-tone': `var(${meta.colorToken})` } as React.CSSProperties}
      title={meta.shortNote}
    >
      {meta.label}
    </span>
  );
}

export function MaturityAdvisory({
  entry,
}: {
  entry: Pick<CatalogEntry, 'slug' | 'exports' | 'native'>;
}) {
  const meta = resolveMaturity(entry);
  if (!meta.advisory) return null;
  return (
    <p
      className="sc-advisory"
      role="note"
      style={{ '--sc-tone': `var(${meta.colorToken})`, margin: 0 } as React.CSSProperties}
    >
      {meta.advisory}
    </p>
  );
}
