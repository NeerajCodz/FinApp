import type { Metadata } from 'next';
import Link from 'next/link';
import { buildAddCommand, buildRunCommand } from '@/lib/clipboard';
import { CodeBlock } from '@/components/docs/code-block';
import { MaturityBadge } from '@/components/docs/maturity-badge';
import { PageHeader, Section } from '@/components/docs/section';
import { MATURITY_LEVELS, getMaturityMeta } from '@/lib/maturity';

export const metadata: Metadata = { title: 'Getting started' };

const ENTRY_POINTS: readonly [string, string][] = [
  ['@finapp/ui/web', 'Web primitives, ThemeProvider and visual helpers.'],
  ['@finapp/ui/native', 'The same primitives for React Native.'],
  ['@finapp/ui/web/styles.css', 'Base styles and token defaults for the web primitives.'],
  ['@finapp/ui/tokens', 'createTokens, type scale, spacing, layout and motion tokens.'],
  ['@finapp/ui/charts', 'Line, column, donut, ranked bars, meters, rings, heatmap.'],
  ['@finapp/ui/analytics', 'Spending, cash flow, breakdown and insight charts.'],
  ['@finapp/ui/finance', 'Finance screens and parts: transactions, groups, goals, accounts.'],
  ['@finapp/ui/home', 'Home dashboard sections.'],
  ['@finapp/ui/activity', 'Activity summary, filters and lists.'],
  ['@finapp/ui/chat', 'Chat thread and voice messages.'],
  ['@finapp/ui/ai', 'FinAI assistant screen, markdown, steps and surfaces.'],
  ['@finapp/ui/illustrations', 'Theme-token illustrations (web and native).'],
  ['@finapp/ui/icons/native', 'The FinApp icon set for React Native.'],
  ['@finapp/widgets', 'MCP App widgets rendered from tool results.'],
];

export default function GettingStartedPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Guide"
        title="Getting started"
        lede="@finapp/ui is a private workspace package: apps in the monorepo link it with Bun's workspace protocol and import TypeScript source directly."
      />

      <Section id="install" title="1. Link the package">
        <p className="sc-muted" style={{ margin: 0 }}>
          From the repo root, add the package to your app. Add @finapp/widgets too if you render MCP
          widgets.
        </p>
        <CodeBlock code={buildAddCommand('apps/your-app')} label="Terminal" highlight={false} />
        <CodeBlock
          code={buildAddCommand('apps/your-app', ['@finapp/ui', '@finapp/widgets'])}
          label="With widgets"
          highlight={false}
        />
      </Section>

      <Section id="next-config" title="2. Transpile it (Next.js)">
        <p className="sc-muted" style={{ margin: 0 }}>
          The packages ship TypeScript, so Next must transpile them. Shared screens also import
          Convex domain helpers through the <code className="sc-inline-code">@convex/*</code> alias.
        </p>
        <CodeBlock
          label="next.config.ts"
          code={`import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@finapp/ui', '@finapp/widgets'],
};

export default nextConfig;`}
        />
        <CodeBlock
          label="tsconfig.json (paths)"
          code={`"paths": {
  "@convex/*": ["../../convex/*"],
  "@finapp/widgets": ["../../packages/widgets/src/index.ts"]
}`}
        />
      </Section>

      <Section id="theme" title="3. Styles, fonts and theme">
        <p className="sc-muted" style={{ margin: 0 }}>
          Import the stylesheet once, load the three font roles, and wrap the tree in the
          ThemeProvider. It writes every token as a{' '}
          <code className="sc-inline-code">--finapp-*</code> variable, so CSS and SVG follow light,
          dark and the accent.
        </p>
        <CodeBlock
          label="app/layout.tsx"
          code={`import '@finapp/ui/web/styles.css';
import { Manrope, Source_Serif_4, Space_Grotesk } from 'next/font/google';
import { ThemeProvider } from '@finapp/ui/web';

const brand = Space_Grotesk({ subsets: ['latin'], variable: '--font-space-grotesk' });
const sans = Manrope({ subsets: ['latin'], variable: '--font-manrope' });
const ai = Source_Serif_4({ subsets: ['latin'], variable: '--font-source-serif' });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={\`\${brand.variable} \${sans.variable} \${ai.variable}\`}>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}`}
        />
      </Section>

      <Section id="use" title="4. Use components">
        <CodeBlock
          code={`'use client';
import { Button, StatTile } from '@finapp/ui/web';
import { Meter } from '@finapp/ui/charts';

export function Budget() {
  return (
    <>
      <StatTile label="Spent" value="₹42,180" tone="expense" />
      <Meter label="Dining" value={8400} max={10000} />
      <Button onPress={() => save()}>Save</Button>
    </>
  );
}`}
        />
        <p className="sc-muted" style={{ margin: 0 }}>
          Components that read the theme (charts, Sidebar, finance screens) must render inside the
          ThemeProvider, and in client components.
        </p>
      </Section>

      <Section id="entry-points" title="Entry points">
        <div className="sc-table-wrap" role="region" aria-label="Entry points" tabIndex={0}>
          <table className="sc-table">
            <thead>
              <tr>
                <th scope="col">Import</th>
                <th scope="col">What it holds</th>
              </tr>
            </thead>
            <tbody>
              {ENTRY_POINTS.map(([path, text]) => (
                <tr key={path}>
                  <td>
                    <code>{path}</code>
                  </td>
                  <td className="sc-muted">{text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sc-subtle" style={{ margin: 0 }}>
          Feature entry points resolve to the web build in browsers and the native build under React
          Native (package.json conditions).
        </p>
      </Section>

      <Section id="native" title="React Native">
        <p className="sc-muted" style={{ margin: 0 }}>
          Native apps import <code className="sc-inline-code">@finapp/ui/native</code> and wrap in
          its ThemeProvider. See the <Link href="/native">native hub</Link> for differences.
        </p>
      </Section>

      <Section id="maturity" title="Maturity levels">
        <ul style={{ margin: 0, paddingLeft: 0, listStyle: 'none', display: 'grid', gap: 10 }}>
          {MATURITY_LEVELS.map((level) => (
            <li key={level} className="sc-row">
              <MaturityBadge level={level} />
              <span className="sc-muted">
                {getMaturityMeta(level).advisory ?? 'Used by a product screen today.'}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="develop" title="Working on this site">
        <CodeBlock
          label="Terminal"
          highlight={false}
          code={[
            buildRunCommand('dev:ui'),
            buildRunCommand('build:ui'),
            buildRunCommand('test:ui'),
            buildRunCommand('typecheck:ui'),
          ].join('\n')}
        />
        <p className="sc-muted" style={{ margin: 0 }}>
          New exports belong in <code className="sc-inline-code">apps/ui/lib/catalog.ts</code> with
          a demo in <code className="sc-inline-code">apps/ui/demos</code>; a test fails when an
          export of @finapp/ui/web is missing from the catalog.
        </p>
      </Section>
    </div>
  );
}
