import Link from 'next/link';
import { PageHeader } from '@/components/docs/section';

export default function NotFound() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="404"
        title="Nothing here"
        lede="That page is not part of the library. Try the search (⌘K) or the components explorer."
      />
      <Link href="/components" className="sc-link-btn">
        Browse components →
      </Link>
    </div>
  );
}
