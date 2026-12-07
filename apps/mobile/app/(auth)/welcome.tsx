import React from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Text, Typography, useTheme } from '@finapp/ui/native';
import { AuthScaffold } from '@/components/auth/AuthScaffold';
import { AuthSubmit } from '@/components/auth/AuthFields';
import { CoinLogo } from '@/components/brand/CoinLogo';
import { isAuthReturnPath } from '@/lib/authRoutes';

export default function WelcomeScreen() {
  const { tokens } = useTheme();
  const { next: rawNext } = useLocalSearchParams<{ next?: string }>();
  const next = isAuthReturnPath(rawNext) ? rawNext : undefined;
  return (
    <AuthScaffold
      hero
      back={false}
      eyebrow="Money, on your terms"
      title={
        <>
          Less noise.{`\n`}More{' '}
          <Text
            style={{
              color: tokens.primary,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 48,
              lineHeight: 52,
              letterSpacing: -1.8,
            }}
          >
            control.
          </Text>
        </>
      }
      description="Spending, accounts, category limits and shared expenses. One clear place to make sense of it all."
      footer={
        <>
          <AuthSubmit
            label="Create your account"
            onPress={() => router.push({ pathname: '/(auth)/sign-up', params: { next } } as never)}
          />
          <Button
            size="lg"
            variant="outline"
            style={{ borderRadius: 32, minHeight: 56 }}
            onPress={() => router.push({ pathname: '/(auth)/sign-in', params: { next } } as never)}
          >
            I already have an account
          </Button>
          <Typography variant="caption" style={{ textAlign: 'center', paddingTop: 6 }}>
            Start with your email. Make it yours.
          </Typography>
        </>
      }
    >
      <View style={{ alignItems: 'center', justifyContent: 'center', width: '100%' }}>
        <CoinLogo size={220} interactive />
      </View>
    </AuthScaffold>
  );
}
