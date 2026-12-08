import type { Metadata, Viewport } from 'next';
import { Manrope, Source_Serif_4, Space_Grotesk } from 'next/font/google';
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

/** Brand face: display, headings, buttons and the logo. */
const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

/** Reading face for body copy. */
const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-manrope',
  display: 'swap',
});

/** FinAI's voice. */
const sourceSerif = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '600'],
  style: ['normal', 'italic'],
  variable: '--font-source-serif',
  display: 'swap',
});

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
