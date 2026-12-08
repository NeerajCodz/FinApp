import type { Metadata } from 'next';
import { PageHeader } from '@/components/docs/section';
import { IllustrationsGallery } from '@/components/hubs/illustrations-gallery';

export const metadata: Metadata = { title: 'Illustrations' };

export default function IllustrationsPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Illustrations"
        title="Illustrations gallery"
        lede="Empty-state and onboarding scenes, the Finapp mark, and the avatar set. Illustrations use theme tokens only, so switch the theme or accent and watch them follow."
      />
      <IllustrationsGallery />
    </div>
  );
}
