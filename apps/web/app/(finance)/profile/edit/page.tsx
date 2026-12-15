import type { Metadata } from 'next';
import EditProfileScreen from './screen';

export const metadata: Metadata = {
  title: 'Edit profile',
};

export default function EditProfilePage() {
  return <EditProfileScreen />;
}
