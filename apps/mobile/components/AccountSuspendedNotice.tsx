import React from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@finapp/ui/native';
import { useAuthActions } from '@convex-dev/auth/react';
import { useConvexAuth, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { ThemeTokens } from '@finapp/ui/tokens';

/**
 * Covers the app with an "account suspended" screen when the signed-in account is banned or
 * suspended. The server already refuses the account's data (see convex/admin/account.ts).
 */
export function AccountSuspendedNotice({ tokens }: { tokens: ThemeTokens }) {
  const { isAuthenticated } = useConvexAuth();
  const { signOut } = useAuthActions();
  const status = useQuery(api.admin.account.status, isAuthenticated ? {} : 'skip');
  if (!status || status.state === 'active') return null;
  return (
    <View
      accessibilityViewIsModal
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 2000,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: 28,
        backgroundColor: tokens.background,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: tokens.foreground, fontSize: 24, fontWeight: '700', textAlign: 'center' }}
      >
        {status.state === 'banned' ? 'Account banned' : 'Account suspended'}
      </Text>
      <Text style={{ color: tokens.foregroundMuted, textAlign: 'center' }}>
        {status.state === 'banned'
          ? 'This account can no longer use Finapp.'
          : `This account is suspended${
              status.expiresAt ? ` until ${new Date(status.expiresAt).toLocaleString()}` : ''
            }.`}
      </Text>
      {status.reason ? (
        <Text style={{ color: tokens.foreground, textAlign: 'center' }}>
          Reason: {status.reason}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => void signOut()}
        style={{
          paddingHorizontal: 20,
          paddingVertical: 12,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: tokens.border,
        }}
      >
        <Text style={{ color: tokens.foreground, fontWeight: '600' }}>Sign out</Text>
      </Pressable>
    </View>
  );
}
