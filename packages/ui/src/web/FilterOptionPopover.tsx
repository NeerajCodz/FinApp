'use client';

import React, { useRef, useState } from 'react';
import { Button } from './button';
import { useRovingMenu } from './focus-hooks';
import { Popover } from './overlay';

export type FilterOptionPopoverOption = { label: string; value: string };

const CHECKED_MENU_ITEM_SELECTOR = '[role="menuitemradio"][aria-checked="true"]:not([disabled])';

export function FilterOptionPopover({
  label,
  title = label,
  options,
  value,
  displayValue,
  onChange,
}: {
  label: string;
  title?: string;
  options: readonly FilterOptionPopoverOption[];
  value: string;
  displayValue?: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);
  const currentLabel = displayValue ?? selected?.label ?? value;

  const { onKeyDown: onMenuKeyDown } = useRovingMenu({
    open,
    menuRef,
    initialFocusSelector: CHECKED_MENU_ITEM_SELECTOR,
  });

  return (
    <div className="finapp-filter-option-popover">
      <Button
        ref={triggerRef}
        accessibilityLabel={`${label}: ${currentLabel}. Change ${label.toLowerCase()}`}
        accessibilityRole="button"
        aria-haspopup="menu"
        aria-expanded={open}
        className="finapp-filter-option-popover__trigger"
        onPress={() => setOpen((current) => !current)}
        variant="ghost"
        size="sm"
      >
        {label}: {currentLabel}
      </Button>
      <Popover
        visible={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        role="menu"
        ariaLabel={title}
        className="finapp-filter-option-popover__menu"
      >
        <div
          ref={menuRef}
          className="finapp-filter-option-popover__options"
          onKeyDown={onMenuKeyDown}
        >
          {options.map((option) => (
            <Button
              key={option.value}
              role="menuitemradio"
              aria-checked={option.value === value}
              tabIndex={option.value === value ? 0 : -1}
              variant={option.value === value ? 'secondary' : 'ghost'}
              size="sm"
              className="finapp-filter-option-popover__option"
              onPress={() => {
                onChange(option.value);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </Popover>
    </div>
  );
}
