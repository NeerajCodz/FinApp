import { Section, PageHeader } from '@/components/docs/section';

export default function Page() {
  return (
    <div className="sc-page">
      <PageHeader eyebrow="FinApp UI" title="Overview" />
      <Section id="intro" title="Intro" />
    </div>
  );
}
