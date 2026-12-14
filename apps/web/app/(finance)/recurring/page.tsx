import type { Metadata } from 'next';
import ClientPage from './client';

export const metadata: Metadata = {
  title: 'Recurring',
};

export default function Page() {
  return <ClientPage />;
}
