import type { Metadata } from 'next';
import { PageHeader } from '@/components/docs/section';
import { NativeDocsHub } from '@/components/hubs/native-docs-hub';

export const metadata: Metadata = { title: 'React Native' };

export default function NativePage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Native"
        title="React Native hub"
        lede="@finapp/ui/native mirrors the web primitives for the Expo app. They are documented here with props and usage; the live demos on this site run the web builds, which share the same API."
      />
      <NativeDocsHub />
    </div>
  );
}
