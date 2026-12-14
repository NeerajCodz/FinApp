import type { Metadata } from 'next';
import AccountsScreen from './screen';

export const metadata: Metadata = {
  title: 'Accounts',
};

export default function AccountsPage() {
  return <AccountsScreen />;
}
