import type { Metadata } from 'next';
import { PageHeader } from '@/components/docs/section';
import { ThemeCustomizer } from '@/components/hubs/theme-customizer';

export const metadata: Metadata = { title: 'Theme customizer' };

export default function ThemePage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Theme"
        title="Theme customizer"
        lede="Preview an accent, mode and density on real components, check contrast, and export the tokens. Colours come from createTokens in @finapp/ui/tokens, the same function the app uses."
      />
      <ThemeCustomizer />
    </div>
  );
}
