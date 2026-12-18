import type { Metadata, Viewport } from 'next';
import { manrope, spaceGrotesk } from '@finapp/ui/web/fonts';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import '@finapp/ui/web/styles.css';
import './admin.css';
import { Providers } from './providers';

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export const metadata: Metadata = {
  title: {
    default: 'Finapp Admin',
    template: '%s · Finapp Admin',
  },
  description: 'Finapp staff console.',
  applicationName: 'Finapp Admin',
  icons: { icon: '/brand/finapp-logo-admin.svg' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <body>
        <Providers>{children}</Providers>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
