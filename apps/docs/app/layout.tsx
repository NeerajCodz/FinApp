import type { Metadata, Viewport } from 'next';
import { manrope, spaceGrotesk } from '@finapp/ui/web/fonts';
import { MainLandmark, SkipLink } from '@finapp/ui/web';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import '@finapp/ui/web/styles.css';
import './docs.css';
import { THEME_SCRIPT, themeCss } from '@/lib/theme';
import { navigation } from '@/lib/content';
import { DocsHeader } from '@/components/DocsHeader';
import { DocsNavProvider, Sidebar } from '@/components/Sidebar';

export const metadata: Metadata = {
  title: { default: 'FinApp Docs', template: '%s · FinApp Docs' },
  description: 'Guides for FinApp, the MCP server, the public REST API, webhooks and self-hosting.',
  applicationName: 'FinApp Docs',
  icons: { icon: '/brand/finapp-logo-black.svg' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nav = navigation();
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: themeCss() }} />
      </head>
      <body>
        <SkipLink href="#content" />
        <DocsNavProvider>
          <DocsHeader />
          <div className="shell">
            <Sidebar nav={nav} />
            <MainLandmark id="content" className="main">
              {children}
            </MainLandmark>
          </div>
        </DocsNavProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
