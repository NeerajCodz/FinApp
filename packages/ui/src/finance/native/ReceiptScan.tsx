/**
 * Receipt scanning UI for the native composers: the "Scan receipt" card (camera / photos, the
 * Thinking Orb with staged copy while parsing, errors with a retry) and the review notice shown
 * once a draft is filled in. Picking images and calling Convex stay in the app.
 */
import React from 'react';
import { View } from 'react-native';
import { ReceiptText } from '@finapp/ui/icons/native';
import { Camera, ImageUp, Sparkles } from 'lucide-react-native';
import { QuickActionButton } from './QuickForm';
import {
  Button,
  Sheet,
  IconTile,
  StatusPill,
  ThinkingOrb,
  Typography,
  useTheme,
  type ThinkingOrbState,
} from '@finapp/ui/native';
import { Illustration } from '@finapp/ui/illustrations';
import { withAlpha } from '../../tokens';
import { Pressable } from '../../native/Pressable';
import type { ReceiptField, ReceiptScanPhase } from '../../ai/receiptScan';

export type ReceiptScanCardProps = {
  phase: ReceiptScanPhase;
  caption: string;
  orbState: ThinkingOrbState;
  error: string;
  disabled?: boolean;
  onTakePhoto: () => void;
  onChoosePhoto: () => void;
  onDismissError: () => void;
  /** A compact "AI scan" button instead of the full card; camera / photos open in a sheet. */
  compact?: boolean;
};

export function ReceiptScanCard(p: ReceiptScanCardProps) {
  if (p.compact) return <CompactReceiptScan {...p} />;
  return <ReceiptScanPanel {...p} />;
}

function CompactReceiptScan(p: ReceiptScanCardProps) {
  const { tokens } = useTheme();
  const [open, setOpen] = React.useState(false);
  const busy = p.phase === 'uploading' || p.phase === 'reading' || p.phase === 'finding';
  const failed = p.phase === 'error';
  React.useEffect(() => {
    if (failed) setOpen(true);
  }, [failed]);
  const row = (
    label: string,
    Icon: React.ComponentType<{ size?: number; color?: string }>,
    onPress: () => void,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={p.disabled}
      onPress={() => {
        setOpen(false);
        onPress();
      }}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 72,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: pressed ? tokens.surfaceRaised : tokens.surfaceSubtle,
        opacity: p.disabled ? 0.5 : 1,
      })}
    >
      <Icon size={22} color={tokens.foreground} />
      <Typography variant="label">{label}</Typography>
    </Pressable>
  );
  return (
    <>
      <QuickActionButton
        label={busy ? 'Scanning…' : 'AI scan'}
        hint={busy ? p.caption : failed ? p.error : 'Fills the form from a receipt photo'}
        tone={failed ? 'destructive' : undefined}
        disabled={busy || (p.disabled && !failed)}
        onPress={() => setOpen(true)}
        icon={
          busy ? (
            <ThinkingOrb state={p.orbState} size={20} label={p.caption} />
          ) : (
            <Sparkles size={18} color={failed ? tokens.destructive : tokens.primary} />
          )
        }
      />
      <Sheet
        visible={open && !busy}
        title="AI scan"
        onClose={() => {
          setOpen(false);
          if (failed) p.onDismissError();
        }}
      >
        <View style={{ gap: 12 }}>
          {failed ? (
            <Typography accessibilityRole="alert" style={{ color: tokens.destructive }}>
              {p.error}
            </Typography>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {row('Camera', Camera, p.onTakePhoto)}
            {row('Photos', ImageUp, p.onChoosePhoto)}
          </View>
        </View>
      </Sheet>
    </>
  );
}

function ReceiptScanPanel(p: ReceiptScanCardProps) {
  const { tokens } = useTheme();
  const frame = {
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.card,
  } as const;
  if (p.phase === 'uploading' || p.phase === 'reading' || p.phase === 'finding')
    return (
      <View style={[frame, { alignItems: 'center', paddingVertical: 22 }]}>
        <ThinkingOrb state={p.orbState} size={64} label={p.caption} />
        <Typography variant="label" accessibilityLiveRegion="polite">
          {p.caption}
        </Typography>
        <Typography variant="caption">This usually takes a few seconds.</Typography>
      </View>
    );
  if (p.phase === 'error')
    return (
      <View style={[frame, { alignItems: 'center' }]}>
        <Illustration scene="error" size={96} />
        <Typography accessibilityRole="alert" style={{ textAlign: 'center' }}>
          {p.error}
        </Typography>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button size="sm" variant="ghost" onPress={p.onDismissError}>
            Enter manually
          </Button>
          <Button size="sm" variant="outline" disabled={p.disabled} onPress={p.onChoosePhoto}>
            Try another photo
          </Button>
        </View>
      </View>
    );
  return (
    <View style={[frame, { borderStyle: 'dashed', backgroundColor: tokens.surfaceSubtle }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconTile tone="accent" size={40}>
          <ReceiptText size={20} color={tokens.primary} />
        </IconTile>
        <View style={{ flex: 1 }}>
          <Typography variant="label">Scan receipt</Typography>
          <Typography variant="caption">
            Take or pick a photo of the bill. Items are filled in for you.
          </Typography>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          size="sm"
          variant="outline"
          disabled={p.disabled}
          onPress={p.onTakePhoto}
          style={{ flex: 1 }}
          accessibilityLabel="Scan receipt with the camera"
        >
          Take photo
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={p.disabled}
          onPress={p.onChoosePhoto}
          style={{ flex: 1 }}
          accessibilityLabel="Scan receipt from your photos"
        >
          Choose image
        </Button>
      </View>
    </View>
  );
}

const fieldLabels: Record<ReceiptField, string> = {
  merchant: 'merchant',
  occurredAt: 'date',
  currency: 'currency',
  amount: 'total',
  items: 'items',
};

export type ReceiptReview = {
  fields: readonly ReceiptField[];
  itemIds: readonly string[];
  warnings: readonly string[];
};

/** "Check the highlighted details" notice after a scan. */
export function ReceiptReviewNotice({
  review,
  onDismiss,
}: {
  review: ReceiptReview;
  onDismiss?: () => void;
}) {
  const { tokens } = useTheme();
  const flagged = review.fields.map((field) => fieldLabels[field]);
  const clean = !flagged.length && !review.itemIds.length && !review.warnings.length;
  return (
    <View
      accessibilityRole="summary"
      style={{
        gap: 6,
        padding: 12,
        borderRadius: 14,
        backgroundColor: withAlpha(clean ? tokens.positive : tokens.warning, 0.1),
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <StatusPill label="Scanned" tone={clean ? 'income' : 'warning'} />
        <Typography variant="label" style={{ flex: 1 }}>
          {clean ? 'Filled in from your receipt' : 'Check the highlighted details'}
        </Typography>
        {onDismiss ? (
          <Button size="sm" variant="ghost" onPress={onDismiss}>
            Done
          </Button>
        ) : null}
      </View>
      {flagged.length ? (
        <Typography variant="caption">Not sure about the {flagged.join(', ')}.</Typography>
      ) : null}
      {review.warnings.slice(0, 3).map((warning) => (
        <Typography key={warning} variant="caption">
          • {warning}
        </Typography>
      ))}
    </View>
  );
}

/** Small "Check" marker beside a field label the scan was unsure about. */
export function ReviewMark({ show }: { show: boolean }) {
  return show ? <StatusPill label="Check" tone="warning" /> : null;
}
