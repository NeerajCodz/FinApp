import type { Metadata } from 'next';
import NetworkScreen from './screen';

export const metadata: Metadata = {
  title: 'Network',
};

export default function NetworkPage() {
  return <NetworkScreen />;
}
