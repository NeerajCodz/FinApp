/**
 * The full-screen shell every mobile chat uses (FinAI, group chat, direct messages): a header
 * under the status bar, the thread filling the height, and the composer docked to the bottom.
 *
 * Android draws edge to edge, so the window no longer resizes for the keyboard; the frame pads
 * itself on both platforms and drops the bottom safe-area inset while the keyboard is up, so the
 * composer sits right on top of it with no gap.
 */
import React from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Pressable } from '../../native/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft } from 'phosphor-react-native';
import { IconButton } from '../../native/button';
import { Typography } from '../../native/typography';
import { useTheme } from '../../native/ThemeProvider';

/** True while the software keyboard is on screen. */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    // iOS reports the keyboard before it animates in; Android only once it is shown.
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subscriptions = [
      Keyboard.addListener(show, () => setVisible(true)),
      Keyboard.addListener(hide, () => setVisible(false)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  return visible;
}

export type ChatHeaderProps = {
  title: string;
  /** Second line: presence, typing or member count. */
  subtitle?: string;
  /** Colours the subtitle as live activity (someone typing, FinAI working). */
  subtitleActive?: boolean;
  /** Avatar, group tile or logo before the title. */
  leading?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  /** Tapping the title opens details (profile, group settings). */
  onPressTitle?: () => void;
  titleActionLabel?: string;
  /** Icon buttons on the right. */
  actions?: React.ReactNode;
};

/** A chat's top bar: back, avatar or logo, title with a live subtitle, and actions. */
export function ChatHeader(p: ChatHeaderProps) {
  const { tokens } = useTheme();
  const identity = (
    <>
      {p.leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="label"
          numberOfLines={1}
          accessibilityRole="header"
          style={{ color: tokens.foreground, fontSize: 16 }}
        >
          {p.title}
        </Typography>
        {p.subtitle ? (
          <Typography
            variant="caption"
            numberOfLines={1}
            accessibilityLiveRegion="polite"
            style={{ color: p.subtitleActive ? tokens.primary : tokens.foregroundMuted }}
          >
            {p.subtitle}
          </Typography>
        ) : null}
      </View>
    </>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48 }}>
      {p.onBack ? (
        <IconButton label={p.backLabel ?? 'Go back'} variant="ghost" onPress={p.onBack}>
          <ArrowLeft size={21} color={tokens.foreground} />
        </IconButton>
      ) : null}
      {p.onPressTitle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={p.titleActionLabel ?? p.title}
          onPress={p.onPressTitle}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingVertical: 4,
            paddingHorizontal: 6,
            borderRadius: 12,
            backgroundColor: pressed ? tokens.surfaceSubtle : 'transparent',
          })}
        >
          {identity}
        </Pressable>
      ) : (
        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingVertical: 4,
            paddingHorizontal: 6,
          }}
        >
          {identity}
        </View>
      )}
      {p.actions}
    </View>
  );
}

export type ChatScreenFrameProps = {
  header: React.ReactNode;
  children: React.ReactNode;
  /** Padding around the thread and composer (the header keeps its own). */
  bodyStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export function ChatScreenFrame(p: ChatScreenFrameProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ flex: 1, backgroundColor: tokens.background }}
      accessibilityLabel={p.accessibilityLabel}
    >
      <View
        style={{
          paddingTop: insets.top + 6,
          paddingLeft: Math.max(insets.left, 8),
          paddingRight: Math.max(insets.right, 8),
          paddingBottom: 6,
          borderBottomWidth: 1,
          borderBottomColor: tokens.borderSubtle,
          backgroundColor: tokens.background,
        }}
      >
        {p.header}
      </View>
      <View
        style={[
          {
            flex: 1,
            minHeight: 0,
            paddingLeft: Math.max(insets.left, 12),
            paddingRight: Math.max(insets.right, 12),
            paddingTop: 6,
            paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 10),
          },
          p.bodyStyle,
        ]}
      >
        {p.children}
      </View>
    </KeyboardAvoidingView>
  );
}
