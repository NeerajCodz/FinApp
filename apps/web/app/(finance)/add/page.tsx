import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Add transaction',
};

export default function AddPage(): never {
  redirect('/dashboard');
}
