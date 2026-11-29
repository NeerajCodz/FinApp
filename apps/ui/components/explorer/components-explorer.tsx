'use client';

import React from 'react';
import Link from 'next/link';
import { Smartphone } from 'lucide-react';
import { CATALOG, CATALOG_CATEGORIES, searchCatalog, type CatalogCategory } from '@/lib/catalog';
import {
  MATURITY_LEVELS,
  countByMaturity,
  getMaturityMeta,
  resolveMaturity,
  type MaturityLevel,
} from '@/lib/maturity';
import { hasPropsPlayground } from '@/lib/playground';
import { componentHref } from '@/lib/site';
import { MaturityBadge } from '@/components/docs/maturity-badge';
import { Section } from '@/components/docs/section';
import { slugify } from '@/lib/toc';

export function ComponentsExplorer() {
  const [query, setQuery] = React.useState('');
  const [category, setCategory] = React.useState<'All' | CatalogCategory>('All');
  const [maturity, setMaturity] = React.useState<'all' | MaturityLevel>('all');
  const counts = countByMaturity(CATALOG);

  const visible = searchCatalog(query).filter(
    (entry) =>
      (category === 'All' || entry.category === category) &&
      (maturity === 'all' || resolveMaturity(entry).level === maturity),
  );
  const groups = CATALOG_CATEGORIES.map((name) => ({
    name,
    entries: visible.filter((entry) => entry.category === name),
  })).filter((group) => group.entries.length > 0);

  return (
    <>
      <Section id="filters" title="Filter" level={3}>
        <label className="sc-visually-hidden" htmlFor="explorer-search">
          Search components
        </label>
        <input
          id="explorer-search"
          className="sc-input"
          placeholder={`Search ${CATALOG.length} components and charts`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="sc-filter" role="group" aria-label="Category">
          {(['All', ...CATALOG_CATEGORIES] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={category === name}
              onClick={() => setCategory(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="sc-filter" role="group" aria-label="Maturity">
          <button
            type="button"
            aria-pressed={maturity === 'all'}
            onClick={() => setMaturity('all')}
          >
            Any maturity
          </button>
          {MATURITY_LEVELS.filter((level) => counts[level] > 0).map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={maturity === level}
              onClick={() => setMaturity(level)}
            >
              {getMaturityMeta(level).label} ({counts[level]})
            </button>
          ))}
        </div>
        <p className="sc-subtle" aria-live="polite" style={{ margin: 0 }}>
          {visible.length} of {CATALOG.length} shown
        </p>
      </Section>
      {groups.map((group) => (
        <Section key={group.name} id={`cat-${slugify(group.name)}`} title={group.name}>
          <div className="sc-grid">
            {group.entries.map((entry) => (
              <Link key={entry.slug} href={componentHref(entry.slug)} className="sc-card-link">
                <div className="sc-card-link__head">
                  <strong>{entry.title}</strong>
                  <MaturityBadge entry={entry} />
                </div>
                <p>{entry.description}</p>
                <div className="sc-row" style={{ gap: 6 }}>
                  <span className="sc-chip">{entry.importPath.replace('@finapp/ui/', '')}</span>
                  {entry.native ? (
                    <span className="sc-chip">
                      <Smartphone size={11} aria-hidden="true" /> native
                    </span>
                  ) : null}
                  {hasPropsPlayground(entry.slug) ? (
                    <span className="sc-chip">playground</span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        </Section>
      ))}
      {groups.length === 0 ? <p className="sc-muted">Nothing matches those filters.</p> : null}
    </>
  );
}
