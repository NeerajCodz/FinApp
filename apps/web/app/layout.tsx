import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Manrope, Source_Serif_4 } from 'next/font/google';
import appIcon from '../../mobile/assets/icon.png';
import '@finapp/ui/web/styles.css';
import './globals.css';
import './landing.css';
import './auth.css';
import './finance.css';
import './mcp.css';
import { Providers } from './providers';
import { Analytics } from '@vercel/analytics/next';

const spaceGrotesk = localFont({
  src: [
    { path: '../public/fonts/SpaceGrotesk-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../public/fonts/SpaceGrotesk-Medium.ttf', weight: '500', style: 'normal' },
    { path: '../public/fonts/SpaceGrotesk-SemiBold.ttf', weight: '600', style: 'normal' },
    { path: '../public/fonts/SpaceGrotesk-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-space-grotesk',
  display: 'swap',
  fallback: ['Avenir Next', 'sans-serif'],
});

/** Reading face for body copy (the brand face stays for headings, buttons and the logo). */
const manrope = Manrope({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-manrope',
  display: 'swap',
});

/** FinAI's voice in chat replies. */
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
  metadataBase: new URL('https://fin.neeraj.fyi'),
  title: 'Finapp — Money, in sync',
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
      <body>
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
}
