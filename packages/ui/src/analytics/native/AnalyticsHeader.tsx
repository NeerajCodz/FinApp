import React from 'react';
import { View } from 'react-native';
import { ArrowLeft, Download } from 'lucide-react-native';
import { IconButton, Pressable, Typography, useTheme } from '@finapp/ui/native';

type AnalyticsHeaderProps = {
  title?: string;
  onExport?: () => void;
  onBack?: () => void;
};

export function AnalyticsHeader({ title = 'Analytics', onExport, onBack }: AnalyticsHeaderProps) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingBottom: 6,
        borderBottomWidth: 1,
        borderBottomColor: tokens.borderSubtle,
      }}
    >
      {onBack ? (
        <IconButton
          label="Go back"
          variant="ghost"
          onPress={onBack}
          style={{ width: 48, height: 48 }}
        >
          <ArrowLeft size={21} color={tokens.foreground} />
        </IconButton>
      ) : null}
      <Typography variant="heading" accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
        {title}
      </Typography>
      {onExport ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Export analytics"
          onPress={onExport}
          style={({ pressed }) => ({
            minHeight: 48,
            minWidth: 48,
            maxWidth: '45%',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            borderRadius: 8,
            backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
          })}
        >
          <Download size={16} color={tokens.primary} />
          <Typography variant="small" style={{ flexShrink: 1 }}>
            Export
          </Typography>
        </Pressable>
      ) : null}
    </View>
  );
}
