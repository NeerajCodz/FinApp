export interface TocItem {
  id: string;
  label: string;
  level: 2 | 3;
}

export interface TocSectionPosition {
  id: string;
  top: number;
}

/** URL-safe id for a heading ("Props playground" → "props-playground"). */
export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

/**
 * Cleans headings collected from the page: drops ones without text, fills missing ids from the
 * label, de-duplicates ids ("a", "a-2") and clamps levels to 2 or 3.
 */
export function normalizeTocItems(
  raw: readonly { id?: string | null; label?: string | null; level?: number | null }[],
): TocItem[] {
  const used = new Map<string, number>();
  const items: TocItem[] = [];
  for (const heading of raw) {
    const label = heading.label?.replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const base = heading.id?.trim() || slugify(label);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    items.push({
      id: count === 1 ? base : `${base}-${count}`,
      label,
      level: heading.level === 3 ? 3 : 2,
    });
  }
  return items;
}

/**
 * Scroll-spy: the last heading whose top has passed the activation line, or the final heading
 * once the page is scrolled to the bottom.
 */
export function resolveActiveTocId(
  positions: readonly TocSectionPosition[],
  options?: { activationOffset?: number; isNearBottom?: boolean },
): string | null {
  if (positions.length === 0) return null;
  if (options?.isNearBottom) return positions[positions.length - 1]!.id;
  const threshold = options?.activationOffset ?? 120;
  let activeId = positions[0]!.id;
  for (const position of positions) {
    if (position.top <= threshold) activeId = position.id;
    else break;
  }
  return activeId;
}
