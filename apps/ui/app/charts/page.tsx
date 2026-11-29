import type { Metadata } from 'next';
import { PageHeader } from '@/components/docs/section';
import { ChartsHub } from '@/components/hubs/charts-hub';

export const metadata: Metadata = { title: 'Charts' };

export default function ChartsPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Charts"
        title="Charts hub"
        lede="@finapp/ui/charts draws responsive SVG on the web and react-native-svg on native from one shared core: scales, ticks, money labels and path builders. @finapp/ui/analytics builds the product charts on top."
      />
      <ChartsHub />
    </div>
  );
}
