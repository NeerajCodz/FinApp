import type { Metadata } from 'next';
import SupportScreen from './screen';

export const metadata: Metadata = {
  title: 'Support',
};

export default function SupportPage() {
  return <SupportScreen />;
}
