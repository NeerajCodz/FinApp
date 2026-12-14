import type { Metadata } from 'next';
import GroupInvitationScreen from './screen';

export const metadata: Metadata = {
  title: 'Group invitation',
};

export default function GroupInvitationPage() {
  return <GroupInvitationScreen />;
}
