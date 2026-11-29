import type { Metadata } from 'next';
import { CATALOG } from '@/lib/catalog';
import { PageHeader } from '@/components/docs/section';
import { ComponentsExplorer } from '@/components/explorer/components-explorer';

export const metadata: Metadata = { title: 'Components' };

export default function ComponentsPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Components"
        title="Components explorer"
        lede={`Every export of @finapp/ui/web, @finapp/ui/charts and @finapp/ui/analytics: ${CATALOG.length} entries with live demos, props playgrounds and API tables.`}
      />
      <ComponentsExplorer />
    </div>
  );
}
