'use client';

import React from 'react';
import { useAction, useMutation } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ReceiptScanCard, type ReceiptReview } from '@finapp/ui/finance';
import { useReceiptUploadScanner, type ReceiptFormFields } from '@finapp/ui/ai/receipt-scan';

/**
 * "Scan receipt" for the web composers: takes a file (picker, camera capture or drag-and-drop),
 * uploads it to Convex storage, parses it and hands back composer fields. Returns the card to
 * render in the composer's `receiptScan` slot.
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

  const scanner = useReceiptUploadScanner({
    currency,
    generateUploadUrl: () => generateUploadUrl({}),
    registerUpload: (args) =>
      registerUpload({ ticket: args.ticket, storageId: args.storageId as Id<'_storage'> }),
    parse: (args) => parse({ ...args, storageId: args.storageId as Id<'_storage'> }),
    onFields,
    onCurrencyChange,
    onReview,
  });

  function scanFile(file: File) {
    return scanner.scanUpload({
      body: file,
      mimeType: file.type,
      fileName: file.name,
      size: file.size,
    });
  }

  const card = (
    <ReceiptScanCard
      phase={scanner.phase}
      caption={scanner.caption}
      orbState={scanner.orbState}
      error={scanner.error}
      disabled={disabled || scanner.busy}
      onFile={(file) => void scanFile(file)}
      onDismissError={scanner.reset}
      compact
    />
  );
  return { card, busy: scanner.busy };
}
