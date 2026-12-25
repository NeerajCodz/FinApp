'use client';

import React from 'react';

const NESTED_INTERACTIVE_SELECTOR = 'a, button, input, label, select, textarea';

/**
 * Returns true when an event target lies inside a nested interactive element
 * within `currentTarget` so whole-row pointer handlers do not hijack or
 * double-invoke native controls.
 */
export function isNestedInteractiveTarget(
  target: EventTarget | null,
  currentTarget?: EventTarget | null,
): boolean {
  if (!target || typeof target !== 'object') return false;
  const candidate =
    typeof (target as Element).closest === 'function'
      ? (target as Element)
      : ((target as Node).parentElement ?? null);
  if (!candidate || typeof candidate.closest !== 'function') return false;
  const interactive = candidate.closest(NESTED_INTERACTIVE_SELECTOR);
  if (!interactive) return false;
  if (currentTarget && interactive === currentTarget) return false;
  if (
    currentTarget &&
    typeof (currentTarget as Node).contains === 'function' &&
    !(currentTarget as Node).contains(interactive)
  ) {
    return false;
  }
  return true;
}

export type InteractiveTableRowProps = Omit<
  React.HTMLAttributes<HTMLTableRowElement>,
  'onKeyDown' | 'tabIndex'
> & {
  /** Invoked when the user clicks non-interactive space within the row. */
  onActivate?: () => void;
  /** Marks the row as selected for styling via `data-selected="true"`. */
  selected?: boolean;
};

/**
 * Semantic `<tr>` for tables with clickable rows.
 *
 * Never places `tabIndex` or keyboard handlers on `<tr>`; keyboard activation
 * is provided by a nested native `<InteractiveTableRowAction>` `<button>`.
 */
export function InteractiveTableRow({
  onActivate,
  selected = false,
  onClick,
  className,
  children,
  ...rest
}: InteractiveTableRowProps) {
  const classes = ['finapp-interactive-row', className].filter(Boolean).join(' ');

  return (
    <tr
      {...rest}
      className={classes}
      data-interactive={onActivate ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      onClick={(event) => {
        onClick?.(event);
        if (!onActivate || event.defaultPrevented) return;
        if (isNestedInteractiveTarget(event.target, event.currentTarget)) return;
        onActivate();
      }}
    >
      {children}
    </tr>
  );
}

export type InteractiveTableRowActionProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'type'
>;

/**
 * Native `<button type="button">` used inside an `<InteractiveTableRow>` to
 * expose keyboard and assistive-technology activation with a clear accessible name.
 */
export function InteractiveTableRowAction({
  className,
  children,
  ...rest
}: InteractiveTableRowActionProps) {
  const classes = ['finapp-row-action', className].filter(Boolean).join(' ');
  return (
    <button {...rest} type="button" className={classes}>
      {children}
    </button>
  );
}
