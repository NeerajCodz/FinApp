import type { Metadata } from 'next';
import GroupClientPage from '../client';

export const metadata: Metadata = {
  title: 'Group chat',
};

export default function GroupChatPage() {
  return <GroupClientPage />;
}
