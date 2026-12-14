import type { Metadata } from 'next';
import { ListDetailScreen } from '@/components/finance/lists/ListScreens';

export const metadata: Metadata = {
  title: 'List details',
};

export default async function ListPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const linkToken = Array.isArray(query.linkToken) ? query.linkToken[0] : query.linkToken;
  return <ListDetailScreen listId={id} linkToken={linkToken} />;
}
