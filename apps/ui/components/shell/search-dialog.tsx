'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { LiveRegion } from '@finapp/ui/web';
import {
  BarChart3,
  Clock3,
  Component,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  PanelsTopLeft,
  Search,
  Shapes,
  X,
} from 'lucide-react';
import {
  MAX_RECENT_SEARCHES,
  RECENT_SEARCHES_LIMIT_STORAGE_KEY,
  RECENT_SEARCHES_STORAGE_KEY,
  RECENT_SEARCH_LIMIT_PRESETS,
  normalizeRecentSearches,
  readRecentSearchLimit,
  readRecentSearches,
  recordRecentSearch,
  removeRecentSearch,
  resolveRecentSearchEntries,
  writeRecentSearchLimit,
  writeRecentSearches,
} from '@/lib/recent-searches';
import {
  buildSearchTargets,
  searchTargets,
  type SearchGroup,
  type SearchSources,
  type SearchTarget,
} from '@/lib/search';

const GROUP_ICONS: Record<SearchGroup, React.ComponentType<{ size?: number }>> = {
  Pages: FileText,
  Components: Component,
  Charts: BarChart3,
  Blocks: PanelsTopLeft,
  Widgets: LayoutGrid,
  Icons: Shapes,
  Illustrations: ImageIcon,
};

const storage = () => (typeof window === 'undefined' ? null : window.localStorage);

export function SearchDialog({
  open,
  onOpenChange,
  sources,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Widget and illustration names, computed on the server so the shell stays light. */
  sources: SearchSources;
}) {
  const router = useRouter();
  const targets = React.useMemo(() => buildSearchTargets(sources), [sources]);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const returnFocus = React.useRef<HTMLElement | null>(null);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const [limit, setLimit] = React.useState(MAX_RECENT_SEARCHES);
  const [recent, setRecent] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      const nextLimit = readRecentSearchLimit(storage());
      setLimit(nextLimit);
      setRecent(readRecentSearches(storage(), nextLimit));
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setQuery('');
      returnFocus.current?.focus?.();
    }
  }, [open]);

  // Stay in sync with other tabs.
  React.useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === RECENT_SEARCHES_STORAGE_KEY ||
        event.key === RECENT_SEARCHES_LIMIT_STORAGE_KEY
      ) {
        const nextLimit = readRecentSearchLimit(storage());
        setLimit(nextLimit);
        setRecent(readRecentSearches(storage(), nextLimit));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const recentTargets = React.useMemo(
    () => resolveRecentSearchEntries(recent, targets, limit),
    [recent, limit, targets],
  );
  const groups = React.useMemo(() => {
    const results = searchTargets(query, targets);
    return !query.trim() && recentTargets.length
      ? [{ group: 'Recent' as const, items: recentTargets }, ...results]
      : results;
  }, [query, recentTargets, targets]);
  const flat = groups.flatMap((group) => group.items);

  React.useEffect(() => setActive(0), [query]);

  const choose = (target: SearchTarget) => {
    const next = recordRecentSearch(recent, target.id, limit);
    setRecent(writeRecentSearches(storage(), next, limit));
    onOpenChange(false);
    router.push(target.href);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onOpenChange(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = (active + delta + flat.length) % flat.length;
      setActive(next);
      listRef.current
        ?.querySelector(`[data-index="${next}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      const target = flat[active];
      if (target) {
        event.preventDefault();
        choose(target);
      }
    } else if (event.key === 'Tab') {
      // Keep focus inside the dialog: the input is the only tab stop besides the footer.
      const focusable = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>('input, select, button[data-tab]'),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  if (!open) return null;

  let index = -1;
  const activeId = flat[active] ? `search-option-${active}` : undefined;
  const statusMessage = query.trim()
    ? flat.length === 0
      ? `No results for “${query}”.`
      : `${flat.length} ${flat.length === 1 ? 'result' : 'results'} for “${query}”.`
    : '';

  return (
    <div
      className="sc-search-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
    >
      <div
        className="sc-search"
        role="dialog"
        aria-modal="true"
        aria-label="Search the library"
        onKeyDown={onKeyDown}
      >
        <div className="sc-search__input">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-label="Search components, blocks, widgets, icons and pages"
            placeholder="Search components, blocks, widgets, icons…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <kbd className="sc-kbd">Esc</kbd>
        </div>
        <LiveRegion visuallyHidden debounceMs={300}>
          {statusMessage}
        </LiveRegion>
        <div className="sc-search__list" id="search-results" role="listbox" ref={listRef}>
          {flat.length === 0 ? (
            <p className="sc-search__empty">No results for “{query}”.</p>
          ) : (
            groups.map((group) => (
              <div key={group.group} role="group" aria-label={group.group}>
                <div className="sc-search__group">
                  <span>{group.group}</span>
                  {group.group === 'Recent' ? (
                    <button
                      type="button"
                      data-tab
                      className="sc-link-btn"
                      onClick={() => setRecent(writeRecentSearches(storage(), [], limit))}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
                {group.items.map((target) => {
                  index += 1;
                  const itemIndex = index;
                  const Icon = group.group === 'Recent' ? Clock3 : GROUP_ICONS[target.group];
                  return (
                    <div key={`${group.group}-${target.id}`} style={{ display: 'flex' }}>
                      <button
                        type="button"
                        id={`search-option-${itemIndex}`}
                        role="option"
                        aria-selected={itemIndex === active}
                        data-index={itemIndex}
                        tabIndex={-1}
                        className="sc-search__item"
                        onMouseMove={() => setActive(itemIndex)}
                        onClick={() => choose(target)}
                      >
                        <span className="sc-search__icon" aria-hidden="true">
                          <Icon size={15} />
                        </span>
                        <span>{target.title}</span>
                        {target.subtitle ? <small>{target.subtitle}</small> : null}
                      </button>
                      {group.group === 'Recent' ? (
                        <button
                          type="button"
                          className="sc-icon-btn"
                          style={{ border: 0, width: 32 }}
                          tabIndex={-1}
                          aria-label={`Remove ${target.title} from recent searches`}
                          onClick={() =>
                            setRecent(
                              writeRecentSearches(
                                storage(),
                                removeRecentSearch(recent, target.id),
                                limit,
                              ),
                            )
                          }
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="sc-search__footer">
          <span>
            <kbd className="sc-kbd">↑</kbd> <kbd className="sc-kbd">↓</kbd> move ·{' '}
            <kbd className="sc-kbd">Enter</kbd> open
          </span>
          <label className="sc-row" style={{ gap: 6 }}>
            Keep recent
            <select
              value={limit}
              onChange={(event) => {
                const next = writeRecentSearchLimit(storage(), Number(event.target.value));
                setLimit(next);
                setRecent((current) =>
                  writeRecentSearches(storage(), normalizeRecentSearches(current, next), next),
                );
              }}
            >
              {RECENT_SEARCH_LIMIT_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}
