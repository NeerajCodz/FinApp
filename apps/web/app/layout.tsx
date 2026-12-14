import type { Metadata, Viewport } from 'next';
import { manrope, sourceSerif, spaceGrotesk } from '@finapp/ui/web/fonts';
import appIcon from '../assets/icon.png';
import '@finapp/ui/web/styles.css';
import './globals.css';
import './landing.css';
import './auth.css';
import './finance.css';
import './mcp.css';
import { Providers } from './providers';
import { Analytics } from '@vercel/analytics/next';
import { THEME_BOOTSTRAP_SCRIPT, THEME_COLORS } from '@/lib/theme-bootstrap';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: THEME_COLORS.light },
    { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL('https://fin.neeraj.fyi'),
  title: {
    default: 'Finapp — Money, in sync',
    template: '%s · Finapp',
  },
  description: 'A calmer way to keep spending, saving, and shared expenses in sync.',
  applicationName: 'Finapp',
  authors: [{ name: 'Finapp' }],
  creator: 'Finapp',
  publisher: 'Finapp',
  category: 'finance',
  keywords: [
    'personal finance',
    'money management',
    'expense tracking',
    'savings goals',
    'shared expenses',
    'collaborative transaction lists',
  ],
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'Finapp',
    title: 'Finapp — Money, in sync',
    description: 'A calmer way to keep spending, saving, and shared expenses in sync.',
    images: [
      {
        url: '/og/finapp-open-graph.png',
        width: 1200,
        height: 630,
        alt: 'Finapp — a clear place for everyday money and shared expenses',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Finapp — Money, in sync',
    description: 'A calmer way to keep spending, saving, and shared expenses in sync.',
    images: ['/og/finapp-open-graph.png'],
  },
  icons: { icon: appIcon.src },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${manrope.variable} ${sourceSerif.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
}
