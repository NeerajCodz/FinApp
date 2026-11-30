import React from 'react';
import { Slot } from 'expo-router';

/** The app bar and tab bar live in the root AppShell so every finance screen shares them. */
export default function TabsLayout() {
  return <Slot />;
}
