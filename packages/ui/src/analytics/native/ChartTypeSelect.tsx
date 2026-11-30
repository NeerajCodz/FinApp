import React from 'react';
import { FilterSheet } from '@finapp/ui/native';

export type ChartTypeOption = { value: string; label: string };

/** Native twin of the web chart-type picker: "<label>: <type>" trigger opening a sheet. */
export function ChartTypeSelect({
  value,
  options,
  label,
  onChange,
}: {
  value: string;
  options: readonly ChartTypeOption[];
  label: string;
  onChange: (value: string) => void;
}) {
  return (
    <FilterSheet
      label={label}
      title={`${label} chart type`}
      value={value}
      options={options}
      onChange={onChange}
    />
  );
}
