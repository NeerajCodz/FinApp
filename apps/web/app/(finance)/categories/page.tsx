import type { Metadata } from 'next';
import ClientPage from './client';

export const metadata: Metadata = {
  title: 'Categories',
};

export default function Page() {
  return <ClientPage />;
}
