'use client';

import React, { useId } from 'react';
import { Button, IconButton } from './button';
import { mergeRefs, useHoverFocusPopup } from './useHoverFocusPopup';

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

type InteractiveChildProps = {
  'aria-haspopup'?: React.AriaAttributes['aria-haspopup'];
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  onPress?: (event: React.MouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  href?: string;
  type?: string;
  tabIndex?: number;
  role?: string;
  ref?: React.Ref<HTMLElement>;
};

const INTERACTIVE_INTRINSIC_TAGS = new Set(['button', 'input', 'select', 'textarea', 'summary']);
const INTERACTIVE_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'switch', 'checkbox']);

function isInteractiveElement(
  node: React.ReactNode,
): node is React.ReactElement<InteractiveChildProps> {
  if (!React.isValidElement<InteractiveChildProps>(node) || node.type === React.Fragment) {
    return false;
  }
  const props = node.props;
  if (typeof node.type === 'string') {
    if (node.type === 'a') return typeof props.href === 'string';
    if (node.type === 'input') return props.type !== 'hidden';
    if (INTERACTIVE_INTRINSIC_TAGS.has(node.type)) return true;
  }
  if (node.type === Button || node.type === IconButton) {
    return true;
  }
  if (
    typeof props.href === 'string' ||
    typeof props.onClick === 'function' ||
    typeof props.onPress === 'function' ||
    (typeof props.role === 'string' && INTERACTIVE_ROLES.has(props.role))
  ) {
    return true;
  }
  return false;
}

function hasVisibleText(node: React.ReactNode): boolean {
  if (typeof node === 'string') return node.trim().length > 0;
  if (typeof node === 'number') return true;
  if (Array.isArray(node)) return node.some(hasVisibleText);
  if (
    React.isValidElement<{
      children?: React.ReactNode;
      'aria-hidden'?: boolean | 'true' | 'false';
    }>(node)
  ) {
    if (node.props['aria-hidden'] === true || node.props['aria-hidden'] === 'true') return false;
    return hasVisibleText(node.props.children);
  }
  return false;
}

/** Hover/focus details that stay in the local stacking context (no portal). */
export function HoverCard({
  children,
  content,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  label = 'Additional information',
  triggerLabel,
  className,
}: HoverCardProps) {
  const dialogId = useId();
  const triggerHintId = useId();
  const { open, close, toggle, triggerRef, popupRef, containerProps } = useHoverFocusPopup({
    open: controlledOpen,
    defaultOpen,
    onOpenChange,
  });

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  };

  let trigger: React.ReactNode;
  if (isInteractiveElement(children)) {
    const childProps = children.props;
    trigger = React.cloneElement(children, {
      ref: mergeRefs(childProps.ref, triggerRef),
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      'aria-controls': open ? dialogId : undefined,
      onClick: (event) => {
        childProps.onClick?.(event);
        if (!event.defaultPrevented) {
          toggle();
        }
      },
      onKeyDown: (event) => {
        childProps.onKeyDown?.(event);
        if (!event.defaultPrevented) {
          handleTriggerKeyDown(event);
        }
      },
    });
  } else {
    const childrenHaveText = hasVisibleText(children);
    const resolvedAriaLabel = childrenHaveText
      ? undefined
      : (triggerLabel ?? 'Show additional information');
    const showSrHint = childrenHaveText && Boolean(triggerLabel);
    trigger = (
      <>
        <button
          ref={(node) => {
            triggerRef.current = node;
          }}
          type="button"
          aria-label={resolvedAriaLabel}
          aria-describedby={showSrHint ? triggerHintId : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? dialogId : undefined}
          onClick={() => toggle()}
          onKeyDown={handleTriggerKeyDown}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            border: 0,
            padding: 0,
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            lineHeight: 'inherit',
            cursor: 'pointer',
          }}
        >
          {children}
        </button>
        {showSrHint ? (
          <span id={triggerHintId} className="finapp-sr-only">
            {triggerLabel}
          </span>
        ) : null}
      </>
    );
  }

  return (
    <div
      className={className}
      {...containerProps}
      style={{ position: 'relative', display: 'inline-flex' }}
    >
      {trigger}
      {open ? (
        <div
          ref={(node) => {
            popupRef.current = node;
          }}
          style={{
            position: 'absolute',
            zIndex: 1000,
            top: '100%',
            insetInlineStart: 0,
            paddingTop: 8,
          }}
        >
          <div
            id={dialogId}
            role="dialog"
            aria-label={label}
            style={{
              position: 'relative',
              minWidth: 220,
              maxWidth: 'min(360px, calc(100vw - 24px))',
              padding: 16,
              color: 'var(--finapp-popover-foreground)',
              background: 'var(--finapp-popover)',
              border: '1px solid var(--finapp-border)',
              borderRadius: 14,
              boxShadow: '0 16px 48px #00000080', // theme-exempt: shadows stay black in both themes
            }}
          >
            <button
              className="finapp-target"
              type="button"
              aria-label="Close additional information"
              onClick={() => close({ restoreFocus: true })}
              style={{
                position: 'absolute',
                insetBlockStart: 6,
                insetInlineEnd: 8,
                border: 0,
                padding: '2px 6px',
                color: 'var(--finapp-foreground-muted)',
                background: 'transparent',
                font: 'inherit',
                cursor: 'pointer',
              }}
            >
              ×
            </button>
            {content}
          </div>
        </div>
      ) : null}
    </div>
  );
}
