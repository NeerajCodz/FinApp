import type { Metadata } from 'next';
import ClientPage from './client';

export const metadata: Metadata = {
  title: 'Account details',
};

export default function Page() {
  return <ClientPage />;
}
