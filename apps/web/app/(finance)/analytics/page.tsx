import type { Metadata } from 'next';
import ClientPage from './client';

export const metadata: Metadata = {
  title: 'Analytics',
};

export default function Page() {
  return <ClientPage />;
}
