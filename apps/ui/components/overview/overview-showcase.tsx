'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Plus } from 'lucide-react';
import {
  Button,
  IconTile,
  StatTile,
  StatusPill,
  ThinkingOrb,
  ToggleGroup,
  Typography,
} from '@finapp/ui/web';
import { Meter, RingProgress } from '@finapp/ui/charts';
import { Illustration } from '@finapp/ui/illustrations';
import { CATALOG, CATALOG_CATEGORIES, entriesByCategory } from '@/lib/catalog';
import { MATURITY_LEVELS, countByMaturity, getMaturityMeta } from '@/lib/maturity';
import { componentHref } from '@/lib/site';
import { slugify } from '@/lib/toc';
import { formatInr, spendByMonth } from '@/demos/data';
import { MaturityBadge } from '@/components/docs/maturity-badge';
import { Section } from '@/components/docs/section';

export interface OverviewCounts {
  components: number;
  charts: number;
  blocks: number;
  widgets: number;
  icons: number;
  illustrations: number;
}

const AREAS = [
  { href: '/components', title: 'Components', text: 'Live demos, playgrounds and API tables.' },
  {
    href: '/blocks',
    title: 'Blocks',
    text: 'Dashboards, transaction lists, budgets and split forms.',
  },
  {
    href: '/charts',
    title: 'Charts',
    text: 'Line, column, donut, meters, heatmaps and analytics.',
  },
  {
    href: '/widgets',
    title: 'Widgets',
    text: 'Every MCP App widget with sample and empty states.',
  },
  { href: '/icons', title: 'Icons', text: 'The FinApp icon set, web icons and category emoji.' },
  {
    href: '/illustrations',
    title: 'Illustrations',
    text: 'Token-driven scenes and the avatar set.',
  },
  { href: '/theme', title: 'Theme', text: 'Preview accents and density, export tokens.' },
  { href: '/native', title: 'Native', text: 'React Native parity, props and usage.' },
] as const;

export function OverviewShowcase({ counts }: { counts: OverviewCounts }) {
  const maturity = countByMaturity(CATALOG);
  return (
    <div className="sc-page">
      <section className="sc-hero" aria-labelledby="intro">
        <div>
          <p className="sc-eyebrow">@finapp/ui</p>
          <h1 id="intro" className="sc-title" data-toc="Introduction">
            The FinApp component library
          </h1>
          <p className="sc-lede">
            One set of primitives, charts and finance screens for web and React Native, styled by
            the same tokens the app ships with. Everything here is the real package, rendered live.
          </p>
          <div className="sc-row" style={{ marginTop: 20 }}>
            <Link
              href="/components"
              className="finapp-button finapp-button--primary finapp-button--default"
              style={{ textDecoration: 'none' }}
            >
              Browse components
            </Link>
            <Link href="/docs/getting-started" className="sc-link-btn">
              Getting started <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="sc-stack" aria-label="Live sample" role="group">
          <StatTile
            label="Spent this month"
            value={formatInr(42180)}
            tone="expense"
            icon={<ArrowDownRight size={20} />}
            trend={{ label: '6% more than April', direction: 'up', good: false }}
            series={spendByMonth}
          />
          <div className="sc-row" style={{ justifyContent: 'space-between' }}>
            <ToggleGroup
              type="single"
              label="Period"
              defaultValue="month"
              options={[
                { value: 'week', label: 'Week' },
                { value: 'month', label: 'Month' },
                { value: 'year', label: 'Year' },
              ]}
            />
            <ThinkingOrb state="reasoning" size={28} label="FinAI is thinking" />
          </div>
          <Meter label="🍜 Dining" value={8400} max={10000} detail="₹8,400 of ₹10,000" />
          <div className="sc-row">
            <Button onPress={() => new Promise((resolve) => setTimeout(resolve, 900))}>
              <Plus size={16} aria-hidden="true" /> Add expense
            </Button>
            <StatusPill label="Synced" tone="income" />
          </div>
        </div>
      </section>

      <Section id="at-a-glance" title="At a glance">
        <div className="sc-stat-strip">
          {(
            [
              ['Components', counts.components],
              ['Charts', counts.charts],
              ['Blocks', counts.blocks],
              ['Widgets', counts.widgets],
              ['Icons', counts.icons],
              ['Illustrations', counts.illustrations],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="sc-stat">
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section id="explore" title="Explore">
        <div className="sc-grid">
          {AREAS.map((area) => (
            <Link key={area.href} href={area.href} className="sc-card-link">
              <div className="sc-card-link__head">
                <strong>{area.title}</strong>
                <ArrowRight size={16} aria-hidden="true" />
              </div>
              <p>{area.text}</p>
            </Link>
          ))}
        </div>
      </Section>

      <Section
        id="live-proof"
        title="Live from the package"
        description="A few pieces rendered straight from @finapp/ui; switch the theme in the header and they follow."
      >
        <div className="sc-grid">
          <div className="sc-panel sc-stack" style={{ justifyItems: 'center' }}>
            <RingProgress value={0.64} size={110} stroke={10} label="Japan trip, 64% saved">
              <strong>64%</strong>
            </RingProgress>
            <Typography variant="label">Japan trip</Typography>
          </div>
          <div className="sc-panel sc-stack" style={{ justifyItems: 'center' }}>
            <Illustration scene="splitBill" size={170} />
            <Typography variant="label">Theme-token illustration</Typography>
          </div>
          <div className="sc-panel sc-stack">
            {(
              [
                ['income', ArrowUpRight, 'Salary', '+₹1,20,000'],
                ['expense', ArrowDownRight, 'Big Basket', '₹2,315'],
              ] as const
            ).map(([tone, Icon, title, amount]) => (
              <div key={title} className="sc-row" style={{ justifyContent: 'space-between' }}>
                <span className="sc-row">
                  <IconTile tone={tone} size={36}>
                    <Icon size={18} />
                  </IconTile>
                  {title}
                </span>
                <strong style={{ color: `var(--finapp-${tone})` }}>{amount}</strong>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section
        id="maturity"
        title="Maturity"
        description="Badges come from how each export is used: stable is in a product screen today, beta has web and native builds but no screen uses it yet, alpha is web only and unadopted."
      >
        <div className="sc-row">
          {MATURITY_LEVELS.filter((level) => maturity[level] > 0).map((level) => (
            <span key={level} className="sc-row" style={{ gap: 6 }}>
              <MaturityBadge level={level} />
              <span className="sc-subtle">
                {maturity[level]} · {getMaturityMeta(level).shortNote}
              </span>
            </span>
          ))}
        </div>
      </Section>

      <Section id="catalog" title="Catalog">
        {CATALOG_CATEGORIES.map((category) => (
          <div key={category} className="sc-stack" style={{ gap: 8 }}>
            <h3 className="sc-h3" id={`overview-${slugify(category)}`}>
              {category}
            </h3>
            <div className="sc-row" style={{ gap: 6 }}>
              {entriesByCategory(category).map((entry) => (
                <Link key={entry.slug} href={componentHref(entry.slug)} className="sc-chip">
                  {entry.title}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </Section>
    </div>
  );
}
