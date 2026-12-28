import React from 'react';
import { useTheme } from '@finapp/ui/web';
import { CategoryIconView } from './CategoryIconView';

export function CategoryIcon({
  label,
  icon,
  selected = false,
}: {
  label: string;
  icon?: string;
  selected?: boolean;
}) {
  const { tokens } = useTheme();
  return <CategoryIconView label={label} icon={icon} selected={selected} tokens={tokens} />;
}
