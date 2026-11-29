import React from 'react';
import { Text as RNText, StyleSheet, View, type TextStyle } from 'react-native';
import { useTheme } from './ThemeProvider';
import { typeScale, withAlpha, type TypeVariant } from '../tokens';

/**
 * Custom fonts ship one file per weight, so `fontWeight` alone does nothing on
 * Android. When a style sets a weight but no family, pick the matching Manrope file.
 */
const MANROPE_BY_WEIGHT: Record<string, string> = {
  '100': 'Manrope_400Regular',
  '200': 'Manrope_400Regular',
  '300': 'Manrope_400Regular',
  '400': 'Manrope_400Regular',
  normal: 'Manrope_400Regular',
  '500': 'Manrope_500Medium',
  '600': 'Manrope_600SemiBold',
  '700': 'Manrope_700Bold',
  '800': 'Manrope_700Bold',
  '900': 'Manrope_700Bold',
  bold: 'Manrope_700Bold',
};

export function Text({ children, style, ...props }: React.ComponentProps<typeof RNText>) {
  const { tokens } = useTheme();
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  const weightFamily =
    flat?.fontWeight != null && !flat.fontFamily
      ? MANROPE_BY_WEIGHT[String(flat.fontWeight)]
      : undefined;
  return (
    <RNText
      allowFontScaling
      style={[
        {
          color: tokens.foreground,
          fontFamily: 'Manrope_400Regular',
          fontSize: 15,
          lineHeight: 22,
        },
        style,
        weightFamily ? { fontFamily: weightFamily, fontWeight: 'normal' } : null,
      ]}
      {...props}
    >
      {children}
    </RNText>
  );
}

export const Typography = ({
  children,
  variant = 'body',
  ...props
}: React.ComponentProps<typeof RNText> & { variant?: TypeVariant }) => {
  const { tokens } = useTheme();
  const { fontWeight: _weight, tone, ...type } = typeScale[variant];
  return (
    <Text
      style={[
        type,
        variant === 'hero' && { fontVariant: ['tabular-nums'] },
        tone === 'muted' && { color: tokens.foregroundMuted },
        tone === 'subtle' && { color: tokens.foregroundSubtle },
        props.style,
      ]}
      {...props}
    >
      {children}
    </Text>
  );
};

export const Label = ({ children, ...props }: React.ComponentProps<typeof RNText>) => (
  <Typography variant="label" {...props} style={[{ marginBottom: 8 }, props.style]}>
    {children}
  </Typography>
);

export function Badge({
  children,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof RNText> & {
  variant?: 'default' | 'success' | 'danger' | 'neutral';
}) {
  const { tokens } = useTheme();
  const palette = {
    default: { backgroundColor: tokens.primary, color: tokens.primaryForeground },
    success: { backgroundColor: withAlpha(tokens.positive, 0.1), color: tokens.positive },
    danger: { backgroundColor: withAlpha(tokens.destructive, 0.1), color: tokens.destructive },
    neutral: { backgroundColor: tokens.surfaceRaised, color: tokens.foregroundMuted },
  } as const;
  return (
    <Text
      {...props}
      style={[
        {
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: 999,
          overflow: 'hidden',
          backgroundColor: palette[variant].backgroundColor,
          color: palette[variant].color,
          fontSize: 11,
          lineHeight: 15,
          fontFamily: 'SpaceGrotesk_600SemiBold',
          letterSpacing: 0.2,
        },
        props.style,
      ]}
    >
      {children}
    </Text>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <Typography variant="heading">{title}</Typography>
      {action}
    </View>
  );
}
