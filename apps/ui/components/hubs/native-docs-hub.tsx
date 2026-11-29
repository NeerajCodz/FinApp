'use client';

import React from 'react';
import Link from 'next/link';
import { CATALOG_CATEGORIES } from '@/lib/catalog';
import {
  NATIVE_DIFFERENCES,
  NATIVE_MODULES,
  NATIVE_ONLY,
  nativeParityEntries,
  nativeUsage,
} from '@/lib/native';
import { componentHref } from '@/lib/site';
import { slugify } from '@/lib/toc';
import { CodeBlock } from '@/components/docs/code-block';
import { MaturityBadge } from '@/components/docs/maturity-badge';
import { PropsTable } from '@/components/docs/props-table';
import { Section } from '@/components/docs/section';

export function NativeDocsHub() {
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const parity = nativeParityEntries().filter(
    (entry) =>
      !q ||
      entry.title.toLowerCase().includes(q) ||
      entry.exports.some((name) => name.toLowerCase().includes(q)),
  );

  return (
    <>
      <Section id="setup" title="Setup">
        <CodeBlock
          label="App root"
          code={`import { ThemeProvider } from '@finapp/ui/native';

export default function RootLayout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}`}
        />
        <ul className="sc-muted" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
          {NATIVE_DIFFERENCES.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Section>

      <Section
        id="parity"
        title="Primitives with web parity"
        description="Same export name and props as the web build. Open a row for its props, or the web page for a live demo."
      >
        <input
          className="sc-input"
          aria-label="Filter native components"
          placeholder={`Filter ${nativeParityEntries().length} components`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {CATALOG_CATEGORIES.map((category) => {
          const entries = parity.filter((entry) => entry.category === category);
          if (!entries.length) return null;
          return (
            <div key={category} className="sc-stack" style={{ gap: 8 }}>
              <h3 className="sc-h3" id={`native-${slugify(category)}`}>
                {category}
              </h3>
              {entries.map((entry) => {
                const expanded = open === entry.slug;
                return (
                  <div key={entry.slug} className="sc-panel" style={{ padding: 0 }}>
                    <button
                      type="button"
                      className="sc-search__item"
                      aria-expanded={expanded}
                      aria-controls={`native-props-${entry.slug}`}
                      onClick={() => setOpen(expanded ? null : entry.slug)}
                      style={{ padding: '12px 16px' }}
                    >
                      <strong>{entry.exports.join(', ')}</strong>
                      <MaturityBadge entry={entry} />
                      <small>{expanded ? 'Hide' : 'Props'}</small>
                    </button>
                    {expanded ? (
                      <div
                        id={`native-props-${entry.slug}`}
                        className="sc-stack"
                        style={{ padding: '0 16px 16px' }}
                      >
                        <CodeBlock code={nativeUsage(entry.exports.join(', '))} />
                        <PropsTable props={entry.props} caption={`${entry.title} props`} />
                        <Link href={componentHref(entry.slug)} className="sc-link-btn">
                          Live web demo and playground →
                        </Link>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </Section>

      <Section id="native-only" title="Native-only exports">
        {NATIVE_ONLY.map((entry) => (
          <div key={entry.name} className="sc-panel sc-stack" id={`native-${slugify(entry.name)}`}>
            <div className="sc-card-link__head">
              <h3 className="sc-h3">{entry.name}</h3>
              <code className="sc-subtle">{entry.source}</code>
            </div>
            <p className="sc-muted" style={{ margin: 0 }}>
              {entry.description}
            </p>
            {entry.props.length ? (
              <PropsTable props={entry.props} caption={`${entry.name} props`} />
            ) : null}
            <CodeBlock code={entry.usage} />
          </div>
        ))}
      </Section>

      <Section id="modules" title="Feature modules on native">
        <div className="sc-table-wrap" role="region" aria-label="Native modules" tabIndex={0}>
          <table className="sc-table">
            <thead>
              <tr>
                <th scope="col">Import</th>
                <th scope="col">Native build</th>
              </tr>
            </thead>
            <tbody>
              {NATIVE_MODULES.map((module) => (
                <tr key={module.path}>
                  <td>
                    <code>{module.path}</code>
                  </td>
                  <td className="sc-muted">{module.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
