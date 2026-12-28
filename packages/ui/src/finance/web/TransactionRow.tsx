import React from 'react';
import { Tooltip, useTheme } from '@finapp/ui/web';
import { semanticLabels, type SemanticType, type TransactionType } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { Money } from './Money';
import { TransactionRowView, transactionAmountColor } from './TransactionRowView';

export function TransactionRow({
  title,
  merchant,
  category,
  account,
  categoryIcon,
  date,
  amountMinor,
  currency,
  type,
  semanticType,
  onPress,
}: {
  title: string;
  merchant?: string;
  category?: string;
  categoryIcon?: string;
  account?: string;
  date?: string;
  status?: string;
  amountMinor: bigint;
  currency: string;
  semanticType?: SemanticType;
  type: TransactionType;
  onPress?: () => void;
}) {
  const { tokens } = useTheme();
  const amountColor = transactionAmountColor(type, tokens);
  const categoryDetails = [
    category ? { label: 'Category', value: category } : undefined,
    merchant ? { label: 'Merchant', value: merchant } : undefined,
    account ? { label: 'Account', value: account } : undefined,
  ].filter((item): item is { label: string; value: string } => Boolean(item));
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const hasCategoryDetails = categoryDetails.length > 0;
  const categoryTooltipContent = hasCategoryDetails ? (
    <span
      style={{
        display: 'grid',
        minWidth: 180,
        gap: 6,
        padding: '4px 4px',
        textAlign: 'left',
      }}
    >
      {categoryDetails.map((item) => (
        <span key={item.label}>
          <strong>{item.label}</strong> · {item.value}
        </span>
      ))}
    </span>
  ) : null;
  const supplementaryDetails = [
    semanticLabels[semanticType ?? type],
    category ?? 'Uncategorized',
    merchant,
    account,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <TransactionRowView
      title={title}
      date={date}
      mutedColor={tokens.foregroundMuted}
      amount={
        <Money amountMinor={amountMinor} currency={currency} type={type} color={amountColor} />
      }
      supplementaryDetails={supplementaryDetails}
      onPress={onPress}
      categoryControl={
        <Tooltip
          label={categoryTooltipContent}
          placement="bottom"
          disabled={!hasCategoryDetails}
          toggleOnClick
          open={hasCategoryDetails ? detailsOpen : false}
          onOpenChange={setDetailsOpen}
        >
          <button
            type="button"
            aria-label={`Show category details for ${category ?? title}`}
            aria-expanded={hasCategoryDetails ? detailsOpen : undefined}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: 'var(--finapp-target-min, 24px)',
              minHeight: 'var(--finapp-target-min, 24px)',
              border: 0,
              padding: 0,
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            <CategoryIcon label={category ?? title} icon={categoryIcon} />
          </button>
        </Tooltip>
      }
    />
  );
}
