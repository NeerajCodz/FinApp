import type { Metadata } from 'next';
import { PageHeader } from '@/components/docs/section';
import { IconExplorer } from '@/components/hubs/icon-explorer';

export const metadata: Metadata = { title: 'Icons' };

export default function IconsPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Icons"
        title="Icons explorer"
        lede="The FinApp icon set, the web icons in use and the category emoji. Pick a weight, size and colour token, then copy the import for web or native."
      />
      <IconExplorer />
    </div>
  );
}
