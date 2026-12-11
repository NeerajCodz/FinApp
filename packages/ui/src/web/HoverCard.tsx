'use client';

import React from 'react';

export type HoverCardProps = {
  children: React.ReactNode;
  content: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  label?: string;
  triggerLabel?: string;
  className?: string;
};

/** Hover/focus details that stay in the local stacking context (no portal). */
export function HoverCard({
  children,
  content,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  label = 'Additional information',
  triggerLabel = 'Show additional information',
  className,
}: HoverCardProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const open = controlledOpen ?? uncontrolledOpen;
  const pointerInside = React.useRef(false);
  const focusInside = React.useRef(false);

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    if (next !== open) onOpenChange?.(next);
  };
  const closeIfOutside = () => {
    if (!pointerInside.current && !focusInside.current) setOpen(false);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      setOpen(false);
    }
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      setOpen(!open);
    }
  };

  return (
    <div
      className={className}
      onPointerEnter={() => {
        pointerInside.current = true;
        setOpen(true);
      }}
      onPointerLeave={() => {
        pointerInside.current = false;
        closeIfOutside();
      }}
      onFocus={() => {
        focusInside.current = true;
        setOpen(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          focusInside.current = false;
          closeIfOutside();
        }
      }}
      onKeyDown={onKeyDown}
      style={{ position: 'relative', display: 'inline-flex' }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {children}
      </div>
      {open ? (
        <div
          role="dialog"
          aria-label={label}
          style={{
            position: 'absolute',
            zIndex: 1000,
            top: '100%',
            insetInlineStart: 0,
            minWidth: 220,
            maxWidth: 'min(360px, calc(100vw - 24px))',
            marginTop: 8,
            padding: 16,
            color: 'var(--finapp-popover-foreground)',
            background: 'var(--finapp-popover)',
            border: '1px solid var(--finapp-border)',
            borderRadius: 14,
            boxShadow: '0 16px 48px #00000080', // theme-exempt: shadows stay black in both themes
          }}
        >
          <button
            type="button"
            className="finapp-target"
            aria-label="Close additional information"
            onClick={() => setOpen(false)}
            style={{
              position: 'absolute',
              insetBlockStart: 4,
              insetInlineEnd: 4,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: 'var(--finapp-target-min, 24px)',
              minHeight: 'var(--finapp-target-min, 24px)',
              border: 0,
              borderRadius: 6,
              padding: 0,
              color: 'var(--finapp-foreground-muted)',
              background: 'transparent',
              font: 'inherit',
              lineHeight: 1,
              cursor: 'pointer',
            }}
          >
            ×
          </button>
          {content}
        </div>
      ) : null}
    </div>
  );
}
