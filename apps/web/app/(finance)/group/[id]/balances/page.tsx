import type { Metadata } from 'next';
import GroupBalancesScreen from './screen';

export const metadata: Metadata = {
  title: 'Group balances',
};

export default function GroupBalancesPage() {
  return <GroupBalancesScreen />;
}
