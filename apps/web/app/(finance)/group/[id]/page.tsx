import type { Metadata } from 'next';
import ClientPage from './client';

export const metadata: Metadata = {
  title: 'Group details',
};

export default function Page() {
  return <ClientPage />;
}
