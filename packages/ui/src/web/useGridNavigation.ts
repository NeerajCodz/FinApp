'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type GridRowChunk<T> = {
  rowIndex: number;
  cells: Array<{
    item: T;
    index: number;
    columnIndex: number;
  }>;
};

export function chunkGridRows<T>(items: readonly T[], columns: number): Array<GridRowChunk<T>> {
  const safeColumns = Math.max(1, Math.floor(columns));
  const rows: Array<GridRowChunk<T>> = [];
  for (let start = 0; start < items.length; start += safeColumns) {
    const rowIndex = Math.floor(start / safeColumns);
    const cells: GridRowChunk<T>['cells'] = [];
    for (let offset = 0; offset < safeColumns && start + offset < items.length; offset += 1) {
      cells.push({
        item: items[start + offset]!,
        index: start + offset,
        columnIndex: offset,
      });
    }
    rows.push({ rowIndex, cells });
  }
  return rows;
}

export function computeGridColumns(
  containerWidth: number,
  minItemWidth: number,
  gap: number,
  fallbackColumns = 1,
): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return Math.max(1, Math.floor(fallbackColumns));
  }
  return Math.max(1, Math.floor((containerWidth + gap) / (minItemWidth + gap)));
}

export function computeNextGridIndex(
  currentIndex: number,
  count: number,
  columns: number,
  key: string,
  ctrlKey = false,
): number | null {
  if (count <= 0) return null;
  const safeColumns = Math.max(1, Math.floor(columns));
  const current = Math.max(0, Math.min(currentIndex, count - 1));
  const rowStart = Math.floor(current / safeColumns) * safeColumns;
  const rowEnd = Math.min(rowStart + safeColumns - 1, count - 1);

  switch (key) {
    case 'ArrowRight':
      return Math.min(count - 1, current + 1);
    case 'ArrowLeft':
      return Math.max(0, current - 1);
    case 'ArrowDown': {
      const next = current + safeColumns;
      if (next < count) return next;
      const lastRowStart = Math.floor((count - 1) / safeColumns) * safeColumns;
      return rowStart < lastRowStart ? count - 1 : current;
    }
    case 'ArrowUp':
      return current - safeColumns >= 0 ? current - safeColumns : current;
    case 'Home':
      return ctrlKey ? 0 : rowStart;
    case 'End':
      return ctrlKey ? count - 1 : rowEnd;
    default:
      return null;
  }
}

export type UseGridNavigationOptions<T> = {
  items: readonly T[];
  columns?: number;
  minItemWidth?: number;
  gap?: number;
  defaultColumns?: number;
  selectedIndex?: number;
};

export type GridCellFocusProps<E extends HTMLElement = HTMLButtonElement> = {
  ref: (node: E | null) => void;
  tabIndex: 0 | -1;
  onFocus: () => void;
};

export type UseGridNavigationResult<T, E extends HTMLElement = HTMLButtonElement> = {
  gridRef: React.RefObject<HTMLDivElement | null>;
  columns: number;
  rows: Array<GridRowChunk<T>>;
  activeIndex: number;
  onKeyDown: React.KeyboardEventHandler<HTMLElement>;
  getCellFocusProps: (index: number) => GridCellFocusProps<E>;
};

export function useGridNavigation<T, E extends HTMLElement = HTMLButtonElement>({
  items,
  columns: fixedColumns,
  minItemWidth = 42,
  gap = 6,
  defaultColumns = 6,
  selectedIndex = -1,
}: UseGridNavigationOptions<T>): UseGridNavigationResult<T, E> {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<Array<E | null>>([]);
  const [measuredColumns, setMeasuredColumns] = useState(
    Math.max(1, Math.floor(fixedColumns ?? defaultColumns)),
  );
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);

  useEffect(() => {
    if (fixedColumns !== undefined) return;
    const node = gridRef.current;
    if (!node) return;

    const update = () => {
      const style = typeof window !== 'undefined' ? window.getComputedStyle(node) : null;
      const padLeft = style ? parseFloat(style.paddingLeft) || 0 : 0;
      const padRight = style ? parseFloat(style.paddingRight) || 0 : 0;
      const innerWidth = node.clientWidth - padLeft - padRight;
      const next = computeGridColumns(innerWidth, minItemWidth, gap, defaultColumns);
      setMeasuredColumns((prev) => (prev === next ? prev : next));
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [defaultColumns, fixedColumns, gap, minItemWidth]);

  const columns = Math.max(1, Math.floor(fixedColumns ?? measuredColumns));
  const count = items.length;

  const activeIndex = useMemo(() => {
    if (count <= 0) return -1;
    if (focusedIndex !== null && focusedIndex >= 0 && focusedIndex < count) {
      return focusedIndex;
    }
    if (selectedIndex >= 0 && selectedIndex < count) {
      return selectedIndex;
    }
    return 0;
  }, [count, focusedIndex, selectedIndex]);

  const rows = useMemo(() => chunkGridRows(items, columns), [items, columns]);

  const getCellFocusProps = useCallback(
    (index: number): GridCellFocusProps<E> => ({
      ref: (node) => {
        cellRefs.current[index] = node;
      },
      tabIndex: index === activeIndex ? 0 : -1,
      onFocus: () => {
        setFocusedIndex(index);
      },
    }),
    [activeIndex],
  );

  const onKeyDown = useCallback<React.KeyboardEventHandler<HTMLElement>>(
    (event) => {
      if (count <= 0) return;
      // Ignore synthetic React portal events bubbling from outside this grid DOM subtree.
      if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) {
        return;
      }

      const domFocusedIndex =
        typeof document !== 'undefined'
          ? cellRefs.current.findIndex((node) => node !== null && node === document.activeElement)
          : -1;
      const current = domFocusedIndex >= 0 ? domFocusedIndex : activeIndex;
      const nextIndex = computeNextGridIndex(
        current,
        count,
        columns,
        event.key,
        event.ctrlKey || event.metaKey,
      );
      if (nextIndex === null) return;

      event.preventDefault();
      setFocusedIndex(nextIndex);
      cellRefs.current[nextIndex]?.focus();
    },
    [activeIndex, columns, count],
  );

  return {
    gridRef,
    columns,
    rows,
    activeIndex,
    onKeyDown,
    getCellFocusProps,
  };
}
