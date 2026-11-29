import React from 'react';
import { Stack } from 'expo-router';
import { useReducedMotion } from '@finapp/ui/native';

/**
 * Stack options for the chat screens (FinAI, group chat, direct messages): they push in from the
 * side like a full conversation screen and swipe back, instead of rising like a sheet.
 */
export function ChatRouteOptions() {
  const reduceMotion = useReducedMotion();
  return (
    <Stack.Screen
      options={{
        headerShown: false,
        animation: reduceMotion ? 'none' : 'slide_from_right',
        gestureEnabled: true,
      }}
    />
  );
}
