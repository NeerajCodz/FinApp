import type { Metadata } from 'next';
import GroupHomeScreen from './screen';

export const metadata: Metadata = {
  title: 'Group details',
};

export default function GroupHomePage() {
  return <GroupHomeScreen />;
}
