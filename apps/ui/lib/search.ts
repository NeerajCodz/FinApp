import { BLOCKS } from './blocks';
import { CATALOG } from './catalog';
import { FINAPP_ICONS } from './icons';
import { NAV_LINKS, componentHref } from './site';

export type SearchGroup =
  'Pages' | 'Components' | 'Charts' | 'Blocks' | 'Widgets' | 'Icons' | 'Illustrations';

export const SEARCH_GROUP_ORDER: readonly SearchGroup[] = [
  'Pages',
  'Components',
  'Charts',
  'Blocks',
  'Widgets',
  'Icons',
  'Illustrations',
];

export interface SearchTarget {
  id: string;
  title: string;
  group: SearchGroup;
  href: string;
  subtitle?: string;
  keywords?: string;
}

export interface SearchSources {
  widgets?: readonly { id: string; title: string; domain: string; description: string }[];
  illustrations?: readonly string[];
}

/** Everything the ⌘K dialog can jump to. */
export function buildSearchTargets(sources: SearchSources = {}): SearchTarget[] {
  const targets: SearchTarget[] = NAV_LINKS.map((link) => ({
    id: `page:${link.section}`,
    title: link.label,
    group: 'Pages',
    href: link.href,
  }));
  for (const entry of CATALOG) {
    targets.push({
      id: `component:${entry.slug}`,
      title: entry.title,
      group: entry.kind === 'chart' ? 'Charts' : 'Components',
      href: componentHref(entry.slug),
      subtitle: entry.category,
      keywords: [entry.slug, ...entry.exports, ...(entry.keywords ?? []), entry.description]
        .join(' ')
        .toLowerCase(),
    });
  }
  for (const block of BLOCKS) {
    targets.push({
      id: `block:${block.id}`,
      title: block.title,
      group: 'Blocks',
      href: `/blocks#${block.id}`,
      subtitle: block.category,
      keywords: `${block.description} ${block.includes.join(' ')}`.toLowerCase(),
    });
  }
  for (const widget of sources.widgets ?? []) {
    targets.push({
      id: `widget:${widget.id}`,
      title: widget.title,
      group: 'Widgets',
      href: `/widgets#${widgetAnchor(widget.id)}`,
      subtitle: widget.domain,
      keywords: `${widget.id} ${widget.description}`.toLowerCase(),
    });
  }
  for (const icon of FINAPP_ICONS) {
    targets.push({
      id: `icon:${icon.name}`,
      title: icon.name,
      group: 'Icons',
      href: `/icons?icon=${icon.name}`,
      subtitle: icon.lucide,
      keywords: icon.tags.join(' '),
    });
  }
  for (const scene of sources.illustrations ?? []) {
    targets.push({
      id: `illustration:${scene}`,
      title: scene,
      group: 'Illustrations',
      href: `/illustrations#scene-${scene}`,
    });
  }
  return targets;
}

/** Anchor id for a widget card (ids contain dots). */
export function widgetAnchor(id: string): string {
  return `widget-${id.replace(/[^a-z0-9]+/gi, '-')}`;
}

function score(target: SearchTarget, q: string): number {
  const title = target.title.toLowerCase();
  if (title === q) return 100;
  if (title.startsWith(q)) return 80;
  if (title.split(/\s+/).some((word) => word.startsWith(q))) return 65;
  if (title.includes(q)) return 50;
  if (target.subtitle?.toLowerCase().includes(q)) return 30;
  if (target.keywords?.includes(q)) return 20;
  return 0;
}

/** Ranked matches grouped in display order, capped per group. */
export function searchTargets(
  query: string,
  targets: readonly SearchTarget[],
  perGroup = 6,
): { group: SearchGroup; items: SearchTarget[] }[] {
  const q = query.trim().toLowerCase();
  const groups = new Map<SearchGroup, { target: SearchTarget; score: number }[]>();
  for (const target of targets) {
    const value = q ? score(target, q) : target.group === 'Pages' ? 1 : 0;
    if (value <= 0) continue;
    const list = groups.get(target.group) ?? [];
    list.push({ target, score: value });
    groups.set(target.group, list);
  }
  return SEARCH_GROUP_ORDER.filter((group) => groups.has(group)).map((group) => ({
    group,
    items: groups
      .get(group)!
      .sort((a, b) => b.score - a.score || a.target.title.localeCompare(b.target.title))
      .slice(0, perGroup)
      .map((item) => item.target),
  }));
}
