'use client';

import React from 'react';
import Link from 'next/link';
import { BLOCK_CATEGORIES, BLOCKS, countBlocksByCategory, filterBlocks } from '@/lib/blocks';
import { getEntry } from '@/lib/catalog';
import { componentHref } from '@/lib/site';
import { BLOCK_RENDERS } from '@/demos/blocks';
import { DemoPreview } from '@/components/docs/demo-preview';
import { Section } from '@/components/docs/section';

export function BlocksGallery() {
  const [query, setQuery] = React.useState('');
  const [category, setCategory] = React.useState<(typeof BLOCK_CATEGORIES)[number]>('All');
  const counts = countBlocksByCategory();
  const visible = filterBlocks(query, category);

  return (
    <>
      <Section id="blocks-filter" title="Filter" level={3}>
        <label className="sc-visually-hidden" htmlFor="blocks-search">
          Search blocks
        </label>
        <input
          id="blocks-search"
          className="sc-input"
          placeholder="Search blocks, e.g. split, budget, chart"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="sc-filter" role="group" aria-label="Block category">
          {BLOCK_CATEGORIES.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={category === name}
              onClick={() => setCategory(name)}
            >
              {name} {name === 'All' ? `(${BLOCKS.length})` : `(${counts[name]})`}
            </button>
          ))}
        </div>
      </Section>
      {visible.map((block) => {
        const Render = BLOCK_RENDERS[block.id];
        return (
          <Section key={block.id} id={block.id} title={block.title} description={block.description}>
            <div className="sc-row" style={{ gap: 6 }}>
              <span className="sc-chip">{block.category}</span>
              {block.includes.map((name) => (
                <code key={name} className="sc-inline-code">
                  {name}
                </code>
              ))}
            </div>
            {Render ? (
              <DemoPreview code={block.code} stretch label={block.title}>
                <Render />
              </DemoPreview>
            ) : null}
            {block.related.length ? (
              <p className="sc-subtle" style={{ margin: 0 }}>
                Built with:{' '}
                {block.related.map((slug, index) => {
                  const entry = getEntry(slug);
                  return entry ? (
                    <React.Fragment key={slug}>
                      {index > 0 ? ', ' : ''}
                      <Link href={componentHref(slug)}>{entry.title}</Link>
                    </React.Fragment>
                  ) : null;
                })}
              </p>
            ) : null}
          </Section>
        );
      })}
      {visible.length === 0 ? <p className="sc-muted">No blocks match.</p> : null}
    </>
  );
}
