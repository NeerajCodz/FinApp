'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export type ReorderDirection = 'up' | 'down';

export type ReorderMeta = {
  movedId: string;
  fromIndex: number;
  toIndex: number;
};

/**
 * Computes the next item order when moving `id` one step up or down among
 * reorderable items. Locked (non-reorderable) items stay at their indices.
 */
export function moveReorderableItem<Item>(
  items: readonly Item[],
  getId: (item: Item) => string,
  id: string,
  direction: ReorderDirection,
  canReorder: (item: Item) => boolean = () => true,
): { items: Item[]; meta: ReorderMeta } | null {
  const fromIndex = items.findIndex((item) => getId(item) === id);
  if (fromIndex < 0) return null;
  const current = items[fromIndex];
  if (!current || !canReorder(current)) return null;

  const step = direction === 'up' ? -1 : 1;
  let toIndex = fromIndex + step;
  while (toIndex >= 0 && toIndex < items.length) {
    const candidate = items[toIndex];
    if (candidate && canReorder(candidate)) {
      const next = [...items];
      next[fromIndex] = candidate;
      next[toIndex] = current;
      return {
        items: next,
        meta: { movedId: id, fromIndex, toIndex },
      };
    }
    toIndex += step;
  }
  return null;
}

/**
 * Computes the next item order when dropping `draggedId` onto `targetId`.
 */
export function dropReorderableItem<Item>(
  items: readonly Item[],
  getId: (item: Item) => string,
  draggedId: string,
  targetId: string,
  canReorder: (item: Item) => boolean = () => true,
): { items: Item[]; meta: ReorderMeta } | null {
  if (draggedId === targetId) return null;
  const fromIndex = items.findIndex((item) => getId(item) === draggedId);
  const targetIndex = items.findIndex((item) => getId(item) === targetId);
  if (fromIndex < 0 || targetIndex < 0) return null;
  const dragged = items[fromIndex];
  const target = items[targetIndex];
  if (!dragged || !target || !canReorder(dragged) || !canReorder(target)) return null;

  const next = items.filter((item) => getId(item) !== draggedId);
  const insertAt = next.findIndex((item) => getId(item) === targetId);
  if (insertAt < 0) return null;
  next.splice(insertAt, 0, dragged);
  return {
    items: next,
    meta: { movedId: draggedId, fromIndex, toIndex: insertAt },
  };
}

/**
 * Determines which reorder button should receive focus after moving an item,
 * keeping focus on the activated button or shifting to its sibling at a boundary.
 */
export function resolveReorderFocusDirection(
  preferred: ReorderDirection,
  canMoveUp: boolean,
  canMoveDown: boolean,
): ReorderDirection | null {
  if (preferred === 'up') {
    if (canMoveUp) return 'up';
    if (canMoveDown) return 'down';
    return null;
  }
  if (canMoveDown) return 'down';
  if (canMoveUp) return 'up';
  return null;
}

export type ReorderableListItemContext = {
  id: string;
  index: number;
  reorderable: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  moveUp: () => void;
  moveDown: () => void;
};

export type ReorderableListProps<Item> = {
  items: readonly Item[];
  getId: (item: Item) => string;
  getLabel: (item: Item) => string;
  canReorder?: (item: Item) => boolean;
  onReorder: (nextItems: Item[], meta: ReorderMeta) => void | Promise<void>;
  renderItem: (item: Item, context: ReorderableListItemContext) => React.ReactNode;
  ariaLabel: string;
  className?: string;
  itemClassName?: string;
  getItemProps?: (
    item: Item,
    context: ReorderableListItemContext,
  ) => React.LiHTMLAttributes<HTMLLIElement> | undefined;
  controlsLabel?: (item: Item) => string;
};

/**
 * Semantic `<ul>` / `<li>` reorderable list with single-pointer & keyboard
 * Move Up / Move Down buttons (WCAG 2.2 SC 2.5.7 / G219), progressive
 * HTML5 drag-and-drop, predictable focus management, and an `aria-live="polite"`
 * status region for screen reader announcements.
 */
export function ReorderableList<Item>({
  items,
  getId,
  getLabel,
  canReorder = () => true,
  onReorder,
  renderItem,
  ariaLabel,
  className,
  itemClassName,
  getItemProps,
}: ReorderableListProps<Item>) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const buttonRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const pendingFocusRef = useRef<{ id: string; direction: ReorderDirection } | null>(null);

  const reorderableIndices = items
    .map((item, index) => (canReorder(item) ? index : -1))
    .filter((index) => index >= 0);
  const firstReorderableIndex = reorderableIndices[0] ?? -1;
  const lastReorderableIndex = reorderableIndices[reorderableIndices.length - 1] ?? -1;

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const index = items.findIndex((item) => getId(item) === pending.id);
    if (index < 0) {
      pendingFocusRef.current = null;
      return;
    }
    const item = items[index];
    if (!item || !canReorder(item)) {
      pendingFocusRef.current = null;
      return;
    }
    const canMoveUp = firstReorderableIndex >= 0 && index > firstReorderableIndex;
    const canMoveDown = lastReorderableIndex >= 0 && index < lastReorderableIndex;
    const targetDirection = resolveReorderFocusDirection(pending.direction, canMoveUp, canMoveDown);
    pendingFocusRef.current = null;
    if (!targetDirection) return;
    buttonRefs.current.get(`${pending.id}:${targetDirection}`)?.focus();
  }, [items, getId, canReorder, firstReorderableIndex, lastReorderableIndex]);

  function announceMove(item: Item, toIndex: number, total: number) {
    setAnnouncement(`Moved ${getLabel(item)} to position ${toIndex + 1} of ${total}.`);
  }

  function handleMove(id: string, direction: ReorderDirection) {
    const result = moveReorderableItem(items, getId, id, direction, canReorder);
    if (!result) return;
    const movedItem = result.items[result.meta.toIndex];
    pendingFocusRef.current = { id, direction };
    if (movedItem) {
      announceMove(movedItem, result.meta.toIndex, result.items.length);
    }
    void onReorder(result.items, result.meta);
  }

  function handleDrop(targetId: string) {
    if (!draggingId) return;
    const result = dropReorderableItem(items, getId, draggingId, targetId, canReorder);
    setOverId(null);
    setDraggingId(null);
    if (!result) return;
    const movedItem = result.items[result.meta.toIndex];
    if (movedItem) {
      announceMove(movedItem, result.meta.toIndex, result.items.length);
    }
    void onReorder(result.items, result.meta);
  }

  const listClasses = ['finapp-reorderable-list', className].filter(Boolean).join(' ');

  return (
    <div className="finapp-reorderable-wrap">
      <div className="finapp-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <ul className={listClasses} aria-label={ariaLabel}>
        {items.map((item, index) => {
          const id = getId(item);
          const label = getLabel(item);
          const reorderable = canReorder(item);
          const canMoveUp =
            reorderable && firstReorderableIndex >= 0 && index > firstReorderableIndex;
          const canMoveDown =
            reorderable && lastReorderableIndex >= 0 && index < lastReorderableIndex;
          const isDragging = draggingId === id;
          const isDropTarget = overId === id && draggingId !== null && draggingId !== id;

          const context: ReorderableListItemContext = {
            id,
            index,
            reorderable,
            canMoveUp,
            canMoveDown,
            isDragging,
            isDropTarget,
            moveUp: () => handleMove(id, 'up'),
            moveDown: () => handleMove(id, 'down'),
          };

          const extraProps = getItemProps?.(item, context);
          const liClasses = ['finapp-reorderable-item', itemClassName, extraProps?.className]
            .filter(Boolean)
            .join(' ');

          return (
            <li
              key={id}
              {...extraProps}
              className={liClasses}
              draggable={reorderable}
              data-dragging={isDragging ? 'true' : undefined}
              data-drop={isDropTarget ? 'true' : undefined}
              onDragStart={(event) => {
                extraProps?.onDragStart?.(event);
                if (!reorderable) return;
                setDraggingId(id);
              }}
              onDragEnd={(event) => {
                extraProps?.onDragEnd?.(event);
                setDraggingId(null);
                setOverId(null);
              }}
              onDragOver={(event) => {
                extraProps?.onDragOver?.(event);
                if (!reorderable) return;
                event.preventDefault();
                setOverId(id);
              }}
              onDrop={(event) => {
                extraProps?.onDrop?.(event);
                if (!reorderable) return;
                event.preventDefault();
                handleDrop(id);
              }}
            >
              {renderItem(item, context)}
              {reorderable ? (
                <div className="finapp-reorderable-controls">
                  <button
                    ref={(node) => {
                      if (node) buttonRefs.current.set(`${id}:up`, node);
                      else buttonRefs.current.delete(`${id}:up`);
                    }}
                    type="button"
                    className="finapp-reorderable-btn finapp-target"
                    aria-label={`Move ${label} up`}
                    disabled={!canMoveUp}
                    onClick={() => handleMove(id, 'up')}
                  >
                    <ChevronUp size={15} aria-hidden="true" />
                  </button>
                  <button
                    ref={(node) => {
                      if (node) buttonRefs.current.set(`${id}:down`, node);
                      else buttonRefs.current.delete(`${id}:down`);
                    }}
                    type="button"
                    className="finapp-reorderable-btn finapp-target"
                    aria-label={`Move ${label} down`}
                    disabled={!canMoveDown}
                    onClick={() => handleMove(id, 'down')}
                  >
                    <ChevronDown size={15} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
