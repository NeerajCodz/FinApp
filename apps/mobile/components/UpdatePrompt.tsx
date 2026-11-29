import React from 'react';
import { BackHandler, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, Download, Sparkles, TriangleAlert } from 'lucide-react-native';
import { Button, Sheet, Text, useTheme } from '@finapp/ui/native';
import { withAlpha } from '@finapp/ui/tokens';
import { useAppLock } from '@/lib/security/AppLockProvider';
import { releaseExcerpt, type LatestRelease } from '@/lib/updates/model';
import { useAppUpdate } from '@/providers/UpdateProvider';

/** How long the app must have been ready before the automatic prompt slides in. */
const SHOW_DELAY_MS = 1500;

function VersionStep({ current, next }: { current: string; next: string | null }) {
  const { tokens } = useTheme();
  const chip = (label: string, value: string, strong?: boolean) => (
    <View
      style={{
        flex: 1,
        gap: 2,
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: strong ? withAlpha(tokens.primary, 0.45) : tokens.borderSubtle,
        backgroundColor: strong ? withAlpha(tokens.primary, 0.12) : tokens.surfaceSubtle,
      }}
    >
      <Text style={{ color: tokens.foregroundMuted, fontSize: 11.5 }}>{label}</Text>
      <Text
        style={{
          color: strong ? tokens.primary : tokens.foreground,
          fontSize: 17,
          fontFamily: 'SpaceGrotesk_600SemiBold',
        }}
      >
        {value}
      </Text>
    </View>
  );
  return (
    <View
      accessible
      accessibilityLabel={
        next ? `You have version ${current}. Version ${next} is available.` : `Version ${current}`
      }
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      {chip('Installed', `v${current}`)}
      {next ? (
        <>
          <ArrowRight size={18} color={tokens.foregroundSubtle} />
          {chip('Available', `v${next}`, true)}
        </>
      ) : null}
    </View>
  );
}

function WhatsNew({ release }: { release: LatestRelease }) {
  const { tokens } = useTheme();
  const items = releaseExcerpt(release.notes);
  if (!items.length) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text
        style={{
          color: tokens.foregroundMuted,
          fontSize: 11.5,
          fontFamily: 'Manrope_700Bold',
          letterSpacing: 1.2,
          textTransform: 'uppercase',
        }}
      >
        What’s new
      </Text>
      {items.map((item, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 10 }}>
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              marginTop: 7,
              backgroundColor: tokens.primary,
            }}
          />
          <Text style={{ flex: 1, color: tokens.foreground, fontSize: 13.5, lineHeight: 20 }}>
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}

const updateLabel = Platform.OS === 'ios' ? 'View release' : 'Update';

/** The soft "a new version is out" sheet. */
function UpdateAvailableSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { tokens } = useTheme();
  const update = useAppUpdate();
  // Keep the last release while the sheet animates out.
  const shown = React.useRef<LatestRelease | null>(null);
  if (update.release) shown.current = update.release;
  const release = shown.current;
  if (!release) return null;
  return (
    <Sheet visible={visible} onClose={onClose} title="Update available">
      <View style={{ gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Sparkles size={16} color={tokens.primary} />
          <Text style={{ flex: 1, color: tokens.foregroundMuted, fontSize: 13.5 }}>
            A new version of Finapp is ready to install.
          </Text>
        </View>
        <VersionStep current={update.currentVersion} next={release.version} />
        <WhatsNew release={release} />
        <View style={{ gap: 8 }}>
          <Button
            onPress={() => {
              update.openUpdate();
              onClose();
            }}
          >
            {updateLabel}
          </Button>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button variant="outline" style={{ flex: 1 }} onPress={update.later}>
              Later
            </Button>
            <Button variant="ghost" style={{ flex: 1 }} onPress={update.skip}>
              Skip this version
            </Button>
          </View>
        </View>
      </View>
    </Sheet>
  );
}

/** The blocking screen for builds older than the backend supports. It can't be dismissed. */
function UpdateRequiredScreen() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const update = useAppUpdate();
  React.useEffect(() => {
    // Android back would otherwise navigate the app underneath.
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);
  const next =
    update.status.kind === 'required' && update.status.version ? update.status.version : null;
  return (
    <View
      accessibilityViewIsModal
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: 1500,
        elevation: 15,
        backgroundColor: tokens.background,
      }}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          gap: 22,
          paddingHorizontal: 24,
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 32,
          width: '100%',
          maxWidth: 520,
          alignSelf: 'center',
        }}
      >
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: withAlpha(tokens.warning, 0.16),
          }}
        >
          <TriangleAlert size={30} color={tokens.warning} />
        </View>
        <View style={{ gap: 8 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: tokens.foreground,
              fontSize: 30,
              lineHeight: 34,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              letterSpacing: -0.8,
            }}
          >
            Update required
          </Text>
          <Text
            accessibilityRole="alert"
            style={{ color: tokens.foregroundMuted, fontSize: 15, lineHeight: 22 }}
          >
            This version of Finapp is no longer supported. Update to keep syncing your money.
          </Text>
        </View>
        <VersionStep current={update.currentVersion} next={next} />
        {next && update.release ? <WhatsNew release={update.release} /> : null}
        <Button size="lg" onPress={update.openUpdate}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Download size={18} color={tokens.primaryForeground} />
            <Text style={{ color: tokens.primaryForeground, fontFamily: 'Manrope_700Bold' }}>
              {updateLabel}
            </Text>
          </View>
        </Button>
      </ScrollView>
    </View>
  );
}

/**
 * Shows the update prompts. `ready` is false over auth screens, the account check and other
 * places a sheet mustn't cover; the app lock is checked here too.
 */
export function UpdatePrompt({ ready }: { ready: boolean }) {
  const update = useAppUpdate();
  const { ready: unlocked } = useAppLock();
  const [dismissed, setDismissed] = React.useState(false);
  const [settled, setSettled] = React.useState(false);
  const canShow = ready && unlocked;
  React.useEffect(() => {
    if (!canShow) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [canShow]);

  if (update.decision.kind === 'required') return <UpdateRequiredScreen />;

  const releaseIsNewer = update.status.kind === 'available';
  const visible =
    canShow &&
    ((update.sheetRequested && releaseIsNewer) ||
      (settled && !dismissed && update.decision.kind === 'soft'));
  return (
    <UpdateAvailableSheet
      visible={visible}
      onClose={() => {
        // Closing without choosing hides it until the next launch.
        setDismissed(true);
        update.closeSheet();
      }}
    />
  );
}
