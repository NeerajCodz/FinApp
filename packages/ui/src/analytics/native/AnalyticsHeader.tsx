import React from 'react';
import { View } from 'react-native';
import { ArrowLeft, Download } from 'lucide-react-native';
import { Button, IconButton, Text, Typography, useTheme } from '@finapp/ui/native';

type AnalyticsHeaderProps = {
  onExport: () => void;
  /** Native only: pushed screens show a compact back arrow above the heading. */
  onBack?: () => void;
};

/** Native twin of the web Analytics header: eyebrow, title, description and Export. */
export function AnalyticsHeader({ onExport, onBack }: AnalyticsHeaderProps) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {onBack ? (
        <View style={{ marginLeft: -8 }}>
          <IconButton label="Go back" variant="ghost" onPress={onBack}>
            <ArrowLeft size={21} color={tokens.foreground} />
          </IconButton>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              marginBottom: 8,
              color: tokens.primary,
              fontFamily: 'Manrope_600SemiBold',
              fontSize: 11,
              letterSpacing: 1.2,
            }}
          >
            A CLEARER VIEW OF YOUR MONEY
          </Text>
          <Typography
            variant="title"
            accessibilityRole="header"
            style={{ fontSize: 32, lineHeight: 36 }}
          >
            Analytics
          </Typography>
        </View>
        <Button
          size="sm"
          variant="outline"
          accessibilityLabel="Export analytics"
          onPress={onExport}
          style={{ borderRadius: 8, minHeight: 38, paddingHorizontal: 14 }}
        >
          <Download size={16} color={tokens.foreground} />
          <Typography variant="small" style={{ color: tokens.foreground }}>
            Export
          </Typography>
        </Button>
      </View>
      <Typography
        variant="body"
        style={{ color: tokens.foregroundMuted, fontSize: 15, lineHeight: 22 }}
      >
        Understand your spending, income and overall financial health. Track trends, discover
        insights and make better decisions.
      </Typography>
    </View>
  );
}
