import type { Metadata } from 'next';
import GroupHomeScreen from '../screen';

export const metadata: Metadata = {
  title: 'Group chat',
};

export default function GroupChatPage() {
  return <GroupHomeScreen />;
}
