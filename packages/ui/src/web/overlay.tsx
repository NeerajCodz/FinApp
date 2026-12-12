'use client';

import React, { useId, useRef } from 'react';
import { Button } from './button';
import { useModalFocusTrap, usePopoverDismiss } from './focus-hooks';
import { Typography } from './typography';

export type PopoverProps = {
  visible: boolean;
  children: React.ReactNode;
  className?: string;
  onClose?: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  role?: React.AriaRole;
  ariaLabel?: string;
  autoFocus?: boolean;
};

export function Popover({
  visible,
  children,
  className,
  onClose,
  triggerRef,
  role,
  ariaLabel,
  autoFocus = false,
}: PopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  usePopoverDismiss({
    open: visible,
    popoverRef,
    onClose,
    triggerRef,
    role,
    autoFocus,
  });

  if (!visible) return null;
  return (
    <div
      ref={popoverRef}
      role={role}
      aria-label={ariaLabel}
      tabIndex={autoFocus ? -1 : undefined}
      className={['finapp-popover', className].filter(Boolean).join(' ')}
    >
      {children}
    </div>
  );
}

type OverlayProps = {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  className?: string;
  descriptionId?: string;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
};

export type AlertDialogProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm?: () => void | Promise<void>;
  className?: string;
};

type OverlayKind = 'sheet' | 'dialog' | 'alert' | 'drawer';

function Overlay({
  visible,
  onClose,
  children,
  title = 'Actions',
  className,
  descriptionId,
  initialFocusRef,
  kind,
}: OverlayProps & { kind: OverlayKind }) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useModalFocusTrap({
    visible,
    overlayRef,
    panelRef,
    onClose,
    initialFocusRef,
  });

  if (!visible) return null;
  const role = kind === 'alert' ? 'alertdialog' : 'dialog';
  return (
    <div
      ref={overlayRef}
      className={`finapp-overlay finapp-overlay--${kind}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      data-state="open"
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className={['finapp-overlay__panel', className].filter(Boolean).join(' ')}
      >
        <div className="finapp-overlay__heading">
          {kind === 'sheet' && <span className="finapp-sheet-handle" aria-hidden="true" />}
          <Typography as="h2" variant="heading" id={titleId}>
            {title}
          </Typography>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Close"
            onPress={onClose}
            className="finapp-overlay__close"
          >
            <span aria-hidden="true">×</span>
          </Button>
        </div>
        <div className="finapp-overlay__content">{children}</div>
      </div>
    </div>
  );
}

export function Sheet(props: OverlayProps) {
  return <Overlay {...props} kind="sheet" />;
}

export function Dialog(props: OverlayProps) {
  return <Overlay {...props} kind="dialog" />;
}

export function AlertDialog({
  visible,
  onClose,
  title = 'Confirm action',
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  className,
}: AlertDialogProps) {
  const descriptionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirm = async () => {
    await onConfirm?.();
    onClose();
  };

  return (
    <Overlay
      visible={visible}
      onClose={onClose}
      title={title}
      className={className}
      descriptionId={description ? descriptionId : undefined}
      initialFocusRef={cancelButtonRef}
      kind="alert"
    >
      {description ? (
        <Typography variant="body" id={descriptionId}>
          {description}
        </Typography>
      ) : null}
      {children}
      <div className="finapp-alert-dialog__actions">
        <Button ref={cancelButtonRef} variant="outline" size="sm" onPress={onClose}>
          {cancelLabel}
        </Button>
        <Button variant={destructive ? 'destructive' : 'primary'} size="sm" onPress={confirm}>
          {confirmLabel}
        </Button>
      </div>
    </Overlay>
  );
}

export function Drawer(props: OverlayProps) {
  return <Overlay {...props} kind="drawer" />;
}
