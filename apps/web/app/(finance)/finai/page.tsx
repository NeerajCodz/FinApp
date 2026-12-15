import type { Metadata } from 'next';
import FinaiScreen from './screen';

export const metadata: Metadata = {
  title: 'FinAI',
};

export default function FinaiPage() {
  return <FinaiScreen />;
}
