import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CATALOG, getEntry } from '@/lib/catalog';
import { ComponentDoc } from '@/components/explorer/component-doc';

export const dynamicParams = false;

export function generateStaticParams() {
  return CATALOG.map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = getEntry(slug);
  return entry ? { title: entry.title, description: entry.description } : {};
}

export default async function ComponentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!getEntry(slug)) notFound();
  return <ComponentDoc slug={slug} />;
}
