import localFont from 'next/font/local';

/** Brand face for headings and controls. */
export const spaceGrotesk = localFont({
  src: './SpaceGrotesk.woff2',
  weight: '300 700',
  variable: '--font-space-grotesk',
  display: 'swap',
  fallback: ['Avenir Next', 'sans-serif'],
});

/** Reading face for body copy. */
export const manrope = localFont({
  src: './Manrope.woff2',
  weight: '200 800',
  variable: '--font-manrope',
  display: 'swap',
});

/** Serif voice for FinAI replies. */
export const sourceSerif = localFont({
  src: [
    { path: './SourceSerif4.woff2', weight: '200 900', style: 'normal' },
    { path: './SourceSerif4-Italic.woff2', weight: '200 900', style: 'italic' },
  ],
  variable: '--font-source-serif',
  display: 'swap',
  adjustFontFallback: 'Times New Roman',
  preload: false,
});
