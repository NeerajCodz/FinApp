'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { ArrowUp, Search } from 'lucide-react';
import { normalizeTocItems, resolveActiveTocId, type TocItem } from '@/lib/toc';

/** Collects `[data-toc]` headings from the main column. */
function collect(): TocItem[] {
  const main = document.getElementById('main');
  if (!main) return [];
  const headings = Array.from(main.querySelectorAll<HTMLElement>('[data-toc]'));
  return normalizeTocItems(
    headings.map((element) => ({
      id: element.id,
      label: element.dataset.toc || element.textContent,
      level: element.dataset.tocLevel === '3' ? 3 : 2,
    })),
  );
}

const sameItems = (a: TocItem[], b: TocItem[]) =>
  a.length === b.length && a.every((item, i) => item.id === b[i]!.id && item.label === b[i]!.label);

export function OnPageToc({ onOpenSearch }: { onOpenSearch: () => void }) {
  const pathname = usePathname();
  const [items, setItems] = React.useState<TocItem[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    const refresh = () =>
      setItems((current) => {
        const next = collect();
        return sameItems(current, next) ? current : next;
      });
    refresh();
    // Sections can appear after filtering or lazy rendering.
    const observer = new MutationObserver(refresh);
    observer.observe(main, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname]);

  React.useEffect(() => {
    if (items.length === 0) return;
    const compute = () => {
      const positions = items
        .map((item) => {
          const element = document.getElementById(item.id);
          return element ? { id: item.id, top: element.getBoundingClientRect().top } : null;
        })
        .filter((entry): entry is { id: string; top: number } => entry !== null);
      const doc = document.documentElement;
      const isNearBottom =
        window.innerHeight + window.scrollY >= doc.scrollHeight - 48 && window.scrollY > 40;
      setActiveId(resolveActiveTocId(positions, { activationOffset: 120, isNearBottom }));
    };
    compute();
    window.addEventListener('scroll', compute, { passive: true });
    window.addEventListener('resize', compute, { passive: true });
    return () => {
      window.removeEventListener('scroll', compute);
      window.removeEventListener('resize', compute);
    };
  }, [items]);

  if (items.length === 0) return <aside className="sc-toc" aria-hidden="true" />;

  return (
    <aside className="sc-toc" aria-label="On this page">
      <div>
        <p className="sc-toc__title">On this page</p>
        <ul>
          {items.map((item) => (
            <li key={item.id} data-level={item.level}>
              <button
                type="button"
                aria-current={activeId === item.id ? 'location' : undefined}
                onClick={() => {
                  document
                    .getElementById(item.id)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  history.replaceState(null, '', `#${item.id}`);
                  setActiveId(item.id);
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="sc-toc__footer">
        <button
          type="button"
          className="sc-link-btn"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <ArrowUp size={14} aria-hidden="true" /> Back to top
        </button>
        <button type="button" className="sc-link-btn" onClick={onOpenSearch}>
          <Search size={14} aria-hidden="true" /> Quick search <kbd className="sc-kbd">⌘K</kbd>
        </button>
      </div>
    </aside>
  );
}
