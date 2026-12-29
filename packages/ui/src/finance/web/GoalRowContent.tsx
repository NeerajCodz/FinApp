import React from 'react';
import s from './Goals.module.css';

/** Shared original goal row identity markup, independent of any actions,
 * entity icon, savings calculations, routing or provider data. */
export function GoalRowIdentity({
  name,
  status,
  dateSuffix = '',
  note,
  warning = false,
}: Readonly<{
  name: string;
  status: string;
  dateSuffix?: string;
  note?: string;
  warning?: boolean;
}>) {
  return (
    <span className={s.goalIdentity}>
      <strong>{name}</strong>
      <span className={warning ? s.warning : s.muted}>
        {status}{dateSuffix}
      </span>
      {note && <span className={s.goalNote}>{note}</span>}
    </span>
  );
}

/** Same original goal amount-cell markup. Callers supply already formatted
 * display text; this component never interprets an amount or progress. */
export function GoalRowBalance({
  primary,
  secondary,
  secondaryPrefix = '',
}: Readonly<{ primary: string; secondary: string; secondaryPrefix?: string }>) {
  return (
    <span className={s.goalBalance}>
      <strong>{primary}</strong>
      <span className={s.muted}>{secondaryPrefix}{secondary}</span>
    </span>
  );
}
