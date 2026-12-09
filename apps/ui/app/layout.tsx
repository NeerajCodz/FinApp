import type { Metadata, Viewport } from 'next';
import { manrope, sourceSerif, spaceGrotesk } from '@finapp/ui/web/fonts';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import '@finapp/ui/web/styles.css';
// The shared finance, home and MCP screens are styled by the web app's global sheets.
import '../../web/app/finance.css';
import '../../web/app/mcp.css';
import './showcase.css';
import { listWidgets } from '@finapp/widgets';
import { illustrationScenes } from '@finapp/ui/illustrations/scenes';
import { SiteShell } from '@/components/shell/site-shell';
import type { SearchSources } from '@/lib/search';

/** Search entries for widgets and illustrations, built on the server. */
const searchSources: SearchSources = {
  widgets: listWidgets().map(({ id, title, domain, description }) => ({
    id,
    title,
    domain,
    description,
  })),
  illustrations: Object.keys(illustrationScenes),
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: { default: 'FinApp UI', template: '%s · FinApp UI' },
  description:
    'The FinApp component library: live demos, props playgrounds, finance blocks, charts, MCP widgets, icons, illustrations and the theme customizer.',
  applicationName: 'FinApp UI',
  icons: { icon: '/brand/finapp-logo-black.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${manrope.variable} ${sourceSerif.variable}`}
      suppressHydrationWarning
    >
      <body>
        <SiteShell searchSources={searchSources}>{children}</SiteShell>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
