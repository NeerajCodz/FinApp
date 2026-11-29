import type { Metadata } from 'next';
import { PageHeader } from '@/components/docs/section';
import { BlocksGallery } from '@/components/blocks/blocks-gallery';

export const metadata: Metadata = { title: 'Blocks' };

export default function BlocksPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Blocks"
        title="Finance blocks"
        lede="Real FinApp screens and sections composed from the library and rendered with mock data: dashboards, transaction lists, budgets, split forms, goals, analytics and chat. Nothing here talks to a backend."
      />
      <BlocksGallery />
    </div>
  );
}
