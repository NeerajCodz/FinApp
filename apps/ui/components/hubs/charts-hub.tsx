'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useTheme } from '@finapp/ui/web';
import {
  SERIES_DARK,
  SERIES_LIGHT,
  compactMoney,
  fullMoney,
  neutralColor,
  sequentialColor,
} from '@finapp/ui/charts';
import { CATALOG } from '@/lib/catalog';
import { componentHref } from '@/lib/site';
import { getDemo } from '@/demos';
import { CodeBlock } from '@/components/docs/code-block';
import { DemoPreview } from '@/components/docs/demo-preview';
import { MaturityBadge } from '@/components/docs/maturity-badge';
import { Section } from '@/components/docs/section';

export function ChartsHub() {
  const { isDark } = useTheme();
  const palette = isDark ? SERIES_DARK : SERIES_LIGHT;
  const charts = CATALOG.filter((entry) => entry.kind === 'chart');

  return (
    <>
      <Section
        id="palette"
        title="Series palette"
        description="Categorical colours validated for colour-blind separation on FinApp's light and dark surfaces. Assign in order; a ninth series folds into Other."
      >
        <div
          className="sc-grid"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}
        >
          {palette.map((color, index) => (
            <div key={color} className="sc-swatch">
              <span className="sc-swatch__chip" style={{ background: color }} />
              <span>Series {index + 1}</span>
              <code>{color}</code>
            </div>
          ))}
          <div className="sc-swatch">
            <span className="sc-swatch__chip" style={{ background: neutralColor(isDark) }} />
            <span>Other</span>
            <code>{neutralColor(isDark)}</code>
          </div>
        </div>
        <div
          style={{ display: 'flex', height: 18, borderRadius: 9, overflow: 'hidden' }}
          aria-hidden="true"
        >
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} style={{ flex: 1, background: sequentialColor(i / 11, isDark) }} />
          ))}
        </div>
        <p className="sc-subtle" style={{ margin: 0 }}>
          Sequential ramp for heatmaps (sequentialColor). Money labels: compactMoney(42180) →{' '}
          <code className="sc-inline-code">{compactMoney(42180, 'INR', 'en-IN')}</code>, fullMoney →{' '}
          <code className="sc-inline-code">{fullMoney(42180, 'INR', 'en-IN')}</code>.
        </p>
        <CodeBlock
          code={`import { seriesColor, sequentialColor, compactMoney } from '@finapp/ui/charts';

const color = seriesColor(0, isDark); // first series
const cell = sequentialColor(0.6, isDark); // heatmap shade
const label = compactMoney(42180, 'INR'); // axis tick`}
        />
      </Section>

      {charts.map((entry) => {
        const demo = getDemo(entry.slug);
        return (
          <Section
            key={entry.slug}
            id={`chart-${entry.slug}`}
            title={entry.title}
            description={entry.description}
            actions={
              <span className="sc-row">
                <MaturityBadge entry={entry} />
                <Link href={componentHref(entry.slug)} className="sc-link-btn">
                  Docs and playground <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </span>
            }
          >
            {demo ? (
              <DemoPreview code={demo.code} stretch={demo.stretch} label={entry.title}>
                <demo.Preview />
              </DemoPreview>
            ) : null}
          </Section>
        );
      })}
    </>
  );
}
