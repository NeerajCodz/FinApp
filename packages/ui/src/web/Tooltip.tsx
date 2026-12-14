'use client';

import React, { useId } from 'react';
import { Button, IconButton } from './button';
import { mergeRefs, useHoverFocusPopup } from './useHoverFocusPopup';

export type TooltipPlacement = 'top' | 'bottom';

export type TooltipProps = {
  children: React.ReactNode;
  label: React.ReactNode;
  className?: string;
  placement?: TooltipPlacement;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  toggleOnClick?: boolean;
  disabled?: boolean;
  triggerLabel?: string;
};

type FocusableChildProps = {
  'aria-describedby'?: string;
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  onPress?: (event: React.MouseEvent<HTMLElement>) => void;
  href?: string;
  type?: string;
  tabIndex?: number;
  role?: string;
  ref?: React.Ref<HTMLElement>;
};

const FOCUSABLE_INTRINSIC_TAGS = new Set(['button', 'input', 'select', 'textarea', 'summary']);
const INTERACTIVE_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'switch', 'checkbox']);

function isFocusableElement(
  node: React.ReactNode,
): node is React.ReactElement<FocusableChildProps> {
  if (!React.isValidElement<FocusableChildProps>(node) || node.type === React.Fragment) {
    return false;
  }
  const props = node.props;
  if (typeof props.tabIndex === 'number' && props.tabIndex >= 0) {
    return true;
  }
  if (typeof node.type === 'string') {
    if (node.type === 'a') return typeof props.href === 'string';
    if (node.type === 'input') return props.type !== 'hidden';
    return FOCUSABLE_INTRINSIC_TAGS.has(node.type);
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

function mergeDescribedBy(
  existing: string | undefined,
  id: string | undefined,
): string | undefined {
  if (!id) return existing;
  if (!existing) return id;
  const parts = existing.split(/\s+/).filter(Boolean);
  if (parts.includes(id)) return existing;
  return `${existing} ${id}`;
}

export function Tooltip({
  children,
  label,
  className,
  placement = 'top',
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  toggleOnClick = false,
  disabled = false,
  triggerLabel,
}: TooltipProps) {
  const id = useId();
  const { open, toggle, triggerRef, popupRef, containerProps } = useHoverFocusPopup({
    open: controlledOpen,
    defaultOpen,
    onOpenChange,
    disabled,
  });

  const describedById = disabled ? undefined : id;

  let trigger: React.ReactNode;
  if (isFocusableElement(children)) {
    const childProps = children.props;
    const nextProps: FocusableChildProps = {
      'aria-describedby': mergeDescribedBy(childProps['aria-describedby'], describedById),
      ref: mergeRefs(childProps.ref, triggerRef),
    };
    if (toggleOnClick) {
      nextProps.onClick = (event) => {
        childProps.onClick?.(event);
        if (!event.defaultPrevented) {
          toggle();
        }
      };
    }
    trigger = React.cloneElement(children, nextProps);
  } else {
    trigger = (
      <button
        ref={(node) => {
          triggerRef.current = node;
        }}
        type="button"
        className="finapp-tooltip__trigger finapp-target"
        aria-label={triggerLabel}
        aria-describedby={describedById}
        onClick={toggleOnClick ? () => toggle() : undefined}
      >
        {children}
      </button>
    );
  }

  return (
    <span
      className={['finapp-tooltip', className].filter(Boolean).join(' ')}
      data-open={open || undefined}
      data-placement={placement}
      {...containerProps}
    >
      {trigger}
      {!disabled && (
        <span
          ref={(node) => {
            popupRef.current = node;
          }}
          id={id}
          role="tooltip"
          className="finapp-tooltip__content"
        >
          {label}
        </span>
      )}
    </span>
  );
}
