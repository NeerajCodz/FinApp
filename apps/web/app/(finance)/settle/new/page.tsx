import type { Metadata } from 'next';
import NewSettlementScreen from './screen';

export const metadata: Metadata = {
  title: 'Record settlement',
};

export default function NewSettlementPage() {
  return <NewSettlementScreen />;
}
