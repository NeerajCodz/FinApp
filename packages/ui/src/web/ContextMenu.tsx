'use client';

import React from 'react';
import { Button, IconButton } from './button';
import { usePopoverDismiss, useRovingMenu } from './focus-hooks';

export type ContextMenuItem = {
  label: string;
  disabled?: boolean;
  destructive?: boolean;
  onSelect: () => void;
};

export type ContextMenuProps = {
  children: React.ReactNode;
  items: ContextMenuItem[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  menuLabel?: string;
};

const FOCUSABLE_INTRINSIC_TAGS = new Set(['button', 'input', 'select', 'textarea', 'summary']);

function isFocusableTriggerElement(element: React.ReactElement): boolean {
  const props = element.props as Record<string, unknown>;
  if (typeof props.tabIndex === 'number' && props.tabIndex >= 0) return true;
  if (props.tabIndex === '0') return true;
  if (typeof element.type === 'string') {
    if (FOCUSABLE_INTRINSIC_TAGS.has(element.type)) return true;
    if (element.type === 'a' && props.href !== undefined && props.href !== null) return true;
    return false;
  }
  return element.type === Button || element.type === IconButton;
}

export function ContextMenu({
  children,
  items,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  className,
  menuLabel = 'Context menu',
}: ContextMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const [position, setPosition] = React.useState({ x: 0, y: 0 });
  const rootRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const open = controlledOpen ?? uncontrolledOpen;

  const setOpen = React.useCallback(
    (nextOpen: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(nextOpen);
      onOpenChange?.(nextOpen);
    },
    [controlledOpen, onOpenChange],
  );

  const capturePreviousFocus = () => {
    if (typeof document === 'undefined') return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (active && !menuRef.current?.contains(active)) {
      previousFocusRef.current = active;
    }
  };

  React.useEffect(() => {
    if (!open) return;
    if (!previousFocusRef.current) capturePreviousFocus();
    return () => {
      previousFocusRef.current = null;
    };
  }, [open]);

  usePopoverDismiss({
    open,
    popoverRef: menuRef,
    onClose: () => setOpen(false),
    triggerRef: previousFocusRef,
    role: 'menu',
    ignoreTriggerOutsideClick: false,
  });

  const { onKeyDown: onMenuKeyDown } = useRovingMenu({
    open,
    menuRef,
  });

  const select = (item: ContextMenuItem) => {
    if (item.disabled) return;
    const restoreTarget = previousFocusRef.current;
    item.onSelect();
    setOpen(false);
    if (
      restoreTarget &&
      restoreTarget.isConnected &&
      typeof document !== 'undefined' &&
      (!document.activeElement ||
        document.activeElement === document.body ||
        menuRef.current?.contains(document.activeElement))
    ) {
      restoreTarget.focus();
    }
  };

  let renderedChildren = children;
  if (React.isValidElement(children) && isFocusableTriggerElement(children)) {
    const childProps = children.props as Record<string, unknown>;
    renderedChildren = React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
      'aria-haspopup': childProps['aria-haspopup'] ?? 'menu',
      'aria-expanded': childProps['aria-expanded'] ?? open,
    });
  }

  return (
    <div
      ref={rootRef}
      className={['finapp-context-menu', className].filter(Boolean).join(' ')}
      style={{ display: 'contents' }}
      onContextMenu={(event) => {
        event.preventDefault();
        capturePreviousFocus();
        setPosition({ x: event.clientX, y: event.clientY });
        setOpen(true);
      }}
      onKeyDown={(event) => {
        if (!open && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
          event.preventDefault();
          capturePreviousFocus();
          const target = event.target instanceof HTMLElement ? event.target : rootRef.current;
          const rect = target?.getBoundingClientRect();
          setPosition({ x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
          setOpen(true);
        }
      }}
    >
      {renderedChildren}
      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menuLabel}
          onKeyDown={onMenuKeyDown}
          style={{
            position: 'fixed',
            zIndex: 1000,
            top: position.y,
            left: position.x,
            minWidth: 176,
            maxWidth: 280,
            padding: 4,
            border: '1px solid var(--finapp-border)',
            borderRadius: 10,
            background: 'var(--finapp-popover)',
            boxShadow: '0 12px 32px #0006', // theme-exempt: shadows stay black in both themes
          }}
        >
          {items.map((item, index) => (
            <button
              key={`${item.label}-${index}`}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-menu-index={index}
              disabled={item.disabled}
              onClick={() => select(item)}
              style={{
                display: 'block',
                width: '100%',
                padding: '9px 10px',
                border: 0,
                borderRadius: 7,
                background: 'transparent',
                color: item.destructive ? 'var(--finapp-destructive)' : 'var(--finapp-foreground)',
                textAlign: 'left',
                font: 'inherit',
                cursor: item.disabled ? 'not-allowed' : 'pointer',
                opacity: item.disabled ? 0.5 : 1,
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
