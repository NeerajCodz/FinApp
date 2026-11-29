import React from 'react';
import { Linking, Platform, Share } from 'react-native';
import Constants from 'expo-constants';
import { useQuery } from 'convex/react';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@convex/_generated/api';
import { PRODUCT_VERSION, RELEASE_CHANNEL } from '@convex/shared/version';
import { AboutScreen } from '@finapp/ui/finance';
import {
  diagnosticsText,
  releaseNotesFor,
  updateState,
  versionRows,
  type UpdateState,
} from '@finapp/ui/version';
import { CoinLogo } from '@/components/brand/CoinLogo';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useAppUpdate } from '@/providers/UpdateProvider';
import { toast } from '@/lib/toast';

export default function AboutRoute() {
  const insets = useSafeAreaInsets();
  const { isConnected } = useLocalSync();
  const backend = useQuery(api.system.info, {});
  const live = backend ?? (isConnected ? undefined : null);
  const extra = (Constants.expoConfig?.extra ?? {}) as { gitSha?: string };
  const rows = versionRows({
    platform: 'mobile',
    backend: live,
    commit: extra.gitSha,
    environment: __DEV__ ? 'development' : 'production',
    nativeBuildNumber: Constants.nativeBuildVersion,
    nativePlatform: Platform.OS === 'ios' ? 'ios' : 'android',
  });
  const appUpdate = useAppUpdate();
  const [checking, setChecking] = React.useState(false);
  // GitHub releases know about new versions before the backend does; the backend decides
  // whether this build is still supported.
  const backendState = updateState('mobile', live);
  const update: UpdateState =
    backendState.kind === 'required'
      ? backendState
      : appUpdate.status.kind === 'available'
        ? { kind: 'newer', latest: appUpdate.status.version }
        : backendState.kind === 'newer'
          ? backendState
          : appUpdate.status.kind === 'current'
            ? { kind: 'current' }
            : backendState;
  async function checkNow() {
    setChecking(true);
    try {
      const result = await appUpdate.check(true);
      if (!result.ok)
        toast.info('Couldn’t check for updates', {
          description: 'Check your connection and try again.',
        });
    } finally {
      setChecking(false);
    }
  }

  return (
    <AboutScreen
      logo={<CoinLogo size={150} interactive />}
      productVersion={PRODUCT_VERSION}
      channel={RELEASE_CHANNEL}
      rows={rows}
      notes={releaseNotesFor(PRODUCT_VERSION)}
      update={checking ? { kind: 'checking' } : update}
      onUpdate={appUpdate.openUpdate}
      onCheckForUpdates={checking ? undefined : () => void checkNow()}
      onBack={() =>
        router.canGoBack() ? router.back() : router.replace('/(tabs)/profile' as never)
      }
      onOpenPrivacy={() =>
        void Linking.openURL('https://fin.neeraj.fyi/privacy').catch(() => undefined)
      }
      onShareDiagnostics={() =>
        void Share.share({ message: diagnosticsText(rows) }).catch(() => undefined)
      }
      topInset={insets.top}
      bottomInset={insets.bottom}
    />
  );
}
