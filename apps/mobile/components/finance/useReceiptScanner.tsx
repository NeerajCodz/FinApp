import React, { useCallback } from 'react';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useAction, useMutation } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ReceiptScanCard, type ReceiptReview } from '@finapp/ui/finance';
import { useReceiptUploadScanner, type ReceiptFormFields } from '@finapp/ui/ai/receipt-scan';

/**
 * "Scan receipt" for the mobile composers: picks a photo (camera or library) with
 * expo-image-picker, uploads it to Convex storage, parses it and hands back composer fields.
 * Returns the card to render in the composer's `receiptScan` slot.
 */
export function useReceiptScanner({
  currency,
  disabled,
  onFields,
  onCurrencyChange,
  onReview,
}: {
  /** The composer's currency (account or group); also the parser's fallback currency. */
  currency: string;
  disabled?: boolean;
  onFields: (fields: ReceiptFormFields, review: ReceiptReview) => void;
  /** Rescales current user-edited monetary values when currency precision changes. */
  onCurrencyChange: (fromCurrency: string, toCurrency: string) => void;
  /** Called with a fresh review when the composer's currency changes after a scan. */
  onReview?: (review: ReceiptReview) => void;
}) {
  const generateUploadUrl = useMutation(api.ai.receipts.generateUploadUrl);
  const registerUpload = useMutation(api.ai.receipts.registerUpload);
  const parse = useAction(api.ai.receipts.parse);
  const onSuccess = useCallback(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, []);

  const scanner = useReceiptUploadScanner({
    currency,
    generateUploadUrl: () => generateUploadUrl({}),
    registerUpload: (args) =>
      registerUpload({ ticket: args.ticket, storageId: args.storageId as Id<'_storage'> }),
    parse: (args) => parse({ ...args, storageId: args.storageId as Id<'_storage'> }),
    onFields,
    onCurrencyChange,
    onReview,
    onSuccess,
  });
  const { scanUpload, fail } = scanner;

  const pick = useCallback(
    async (source: 'camera' | 'library') => {
      try {
        if (source === 'camera') {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) {
            fail('Allow camera access in Settings to scan receipts, or choose a photo instead.');
            return;
          }
        }
        const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
        const result =
          source === 'camera'
            ? await ImagePicker.launchCameraAsync(options)
            : await ImagePicker.launchImageLibraryAsync(options);
        const asset = result.canceled ? null : result.assets[0];
        if (!asset) return;
        const image = await (await fetch(asset.uri)).blob();
        await scanUpload({
          body: image,
          mimeType: asset.mimeType,
          fileName: asset.fileName ?? asset.uri,
          size: image.size,
        });
      } catch {
        fail('The photo couldn’t be opened. Try another one.');
      }
    },
    [fail, scanUpload],
  );

  const card = (
    <ReceiptScanCard
      phase={scanner.phase}
      caption={scanner.caption}
      orbState={scanner.orbState}
      error={scanner.error}
      disabled={disabled || scanner.busy}
      onTakePhoto={() => void pick('camera')}
      onChoosePhoto={() => void pick('library')}
      onDismissError={scanner.reset}
      compact
    />
  );
  return { card, busy: scanner.busy };
}
