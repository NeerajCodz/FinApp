import { redirect } from 'next/navigation';

export default async function SharedListsAliasPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  redirect(`/list/shared/${encodeURIComponent(token)}`);
}
