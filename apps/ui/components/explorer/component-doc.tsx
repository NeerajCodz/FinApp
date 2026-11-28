'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Smartphone } from 'lucide-react';
import { CATALOG, getEntry, importSnippet } from '@/lib/catalog';
import { buildAddCommand } from '@/lib/clipboard';
import { getPlaygroundSchema } from '@/lib/playground';
import { componentHref } from '@/lib/site';
import { getDemo } from '@/demos';
import { CodeBlock } from '@/components/docs/code-block';
import { DemoPreview } from '@/components/docs/demo-preview';
import { MaturityAdvisory, MaturityBadge } from '@/components/docs/maturity-badge';
import { PropsPlayground } from '@/components/docs/props-playground';
import { PropsTable } from '@/components/docs/props-table';
import { PageHeader, Section } from '@/components/docs/section';

export function ComponentDoc({ slug }: { slug: string }) {
  const entry = getEntry(slug);
  if (!entry) return null;
  const demo = getDemo(slug);
  const schema = demo?.Playground ? getPlaygroundSchema(slug) : null;
  const Playground = demo?.Playground;
  const index = CATALOG.findIndex((item) => item.slug === slug);
  const previous = CATALOG[index - 1];
  const next = CATALOG[index + 1];

  return (
    <article className="sc-page">
      <div>
        <PageHeader eyebrow={entry.category} title={entry.title} lede={entry.description}>
          <MaturityBadge entry={entry} />
          <span className="sc-chip">
            <code>{entry.importPath}</code>
          </span>
          {entry.native ? (
            <span className="sc-chip">
              <Smartphone size={12} aria-hidden="true" /> Native parity
            </span>
          ) : (
            <span className="sc-chip">Web only</span>
          )}
        </PageHeader>
      </div>
      <MaturityAdvisory entry={entry} />

      <Section id="overview" title="Overview">
        <CodeBlock code={importSnippet(entry)} />
        <p className="sc-subtle" style={{ margin: 0 }}>
          Source: <code className="sc-inline-code">{entry.source}</code>
          {entry.exports.length > 1 ? (
            <>
              {' '}
              · Exports:{' '}
              {entry.exports.map((name) => (
                <code key={name} className="sc-inline-code" style={{ marginRight: 4 }}>
                  {name}
                </code>
              ))}
            </>
          ) : null}
        </p>
      </Section>

      {demo ? (
        <Section
          id="preview"
          title="Preview"
          description="Live, on the real theme tokens. Switch the preview to light or dark, or to phone width."
        >
          <DemoPreview code={demo.code} stretch={demo.stretch} label={entry.title}>
            <demo.Preview />
          </DemoPreview>
        </Section>
      ) : null}

      <Section
        id="playground"
        title="Props playground"
        description={schema && Playground ? 'Change props and copy the generated JSX.' : undefined}
      >
        {schema && Playground ? (
          <PropsPlayground
            key={slug}
            schema={schema}
            render={(state) => <Playground state={state} />}
          />
        ) : (
          <p className="sc-muted" style={{ margin: 0 }}>
            {entry.title} only takes data, elements or handlers (see the API reference), so there is
            nothing to toggle here. The preview above shows its variations.
          </p>
        )}
      </Section>

      <Section id="installation" title="Installation">
        <p className="sc-muted" style={{ margin: 0 }}>
          The library is a private workspace package. Link it into an app of the monorepo, import
          the styles once and wrap the tree in the ThemeProvider.
        </p>
        <CodeBlock code={buildAddCommand('apps/your-app')} label="Terminal" highlight={false} />
        <CodeBlock
          code={`import '@finapp/ui/web/styles.css';\nimport { ThemeProvider } from '@finapp/ui/web';\n${importSnippet(entry)}`}
        />
      </Section>

      <Section id="api" title="API reference">
        <PropsTable props={entry.props} caption={`${entry.title} props`} />
      </Section>

      <Section id="accessibility" title="Accessibility">
        <ul className="sc-muted" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
          {entry.a11y.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Section>

      {entry.native ? (
        <Section id="native" title="React Native">
          <p className="sc-muted" style={{ margin: 0 }}>
            The native build has the same name and props. See the{' '}
            <Link href="/native">native hub</Link> for platform differences.
          </p>
          <CodeBlock
            code={`import { ${entry.exports.join(', ')} } from '${entry.importPath === '@finapp/ui/web' ? '@finapp/ui/native' : entry.importPath}';`}
          />
        </Section>
      ) : null}

      {entry.related && entry.related.length > 0 ? (
        <Section id="related" title="Related">
          <div className="sc-grid">
            {entry.related.map((relatedSlug) => {
              const related = getEntry(relatedSlug);
              if (!related) return null;
              return (
                <Link key={relatedSlug} href={componentHref(relatedSlug)} className="sc-card-link">
                  <div className="sc-card-link__head">
                    <strong>{related.title}</strong>
                    <MaturityBadge entry={related} />
                  </div>
                  <p>{related.description}</p>
                </Link>
              );
            })}
          </div>
        </Section>
      ) : null}

      <nav className="sc-row" aria-label="Pager" style={{ justifyContent: 'space-between' }}>
        {previous ? (
          <Link href={componentHref(previous.slug)} className="sc-link-btn">
            <ArrowLeft size={14} aria-hidden="true" /> {previous.title}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={componentHref(next.slug)} className="sc-link-btn">
            {next.title} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        ) : null}
      </nav>
    </article>
  );
}
