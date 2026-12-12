'use client';

import type React from 'react';
import { useCallback, useRef } from 'react';

export type RovingFocusOrientation = 'horizontal' | 'vertical' | 'both';

export type UseRovingFocusOptions = {
  count: number;
  activeIndex: number;
  isDisabled?: (index: number) => boolean;
  orientation?: RovingFocusOrientation;
  loop?: boolean;
  onActiveIndexChange?: (index: number) => void;
};

export type RovingFocusItemProps<T extends HTMLElement = HTMLElement> = {
  ref: (node: T | null) => void;
  tabIndex: 0 | -1;
};

export type UseRovingFocusResult<T extends HTMLElement = HTMLElement> = {
  tabStopIndex: number;
  getItemProps: (index: number) => RovingFocusItemProps<T>;
  onKeyDown: React.KeyboardEventHandler<HTMLElement>;
  focusItem: (index: number) => void;
};

export function findNextEnabledIndex(
  count: number,
  currentIndex: number,
  delta: 1 | -1,
  isDisabled?: (index: number) => boolean,
  loop = true,
): number {
  if (count <= 0) return -1;
  const start = currentIndex >= 0 && currentIndex < count ? currentIndex : delta === 1 ? -1 : count;
  for (let step = 1; step <= count; step += 1) {
    const raw = start + delta * step;
    if (!loop && (raw < 0 || raw >= count)) return -1;
    const candidate = ((raw % count) + count) % count;
    if (!isDisabled?.(candidate)) return candidate;
  }
  return -1;
}

export function findBoundaryEnabledIndex(
  count: number,
  boundary: 'first' | 'last',
  isDisabled?: (index: number) => boolean,
): number {
  if (count <= 0) return -1;
  if (boundary === 'first') {
    for (let i = 0; i < count; i += 1) {
      if (!isDisabled?.(i)) return i;
    }
    return -1;
  }
  for (let i = count - 1; i >= 0; i -= 1) {
    if (!isDisabled?.(i)) return i;
  }
  return -1;
}

export function useRovingFocus<T extends HTMLElement = HTMLButtonElement>({
  count,
  activeIndex,
  isDisabled,
  orientation = 'both',
  loop = true,
  onActiveIndexChange,
}: UseRovingFocusOptions): UseRovingFocusResult<T> {
  const itemRefs = useRef<Array<T | null>>([]);

  const tabStopIndex =
    activeIndex >= 0 && activeIndex < count && !isDisabled?.(activeIndex)
      ? activeIndex
      : findBoundaryEnabledIndex(count, 'first', isDisabled);

  const focusItem = useCallback((index: number) => {
    itemRefs.current[index]?.focus();
  }, []);

  const getItemProps = useCallback(
    (index: number): RovingFocusItemProps<T> => ({
      ref: (node) => {
        itemRefs.current[index] = node;
      },
      tabIndex: index === tabStopIndex ? 0 : -1,
    }),
    [tabStopIndex],
  );

  const onKeyDown = useCallback<React.KeyboardEventHandler<HTMLElement>>(
    (event) => {
      if (count <= 0) return;
      const allowHorizontal = orientation === 'horizontal' || orientation === 'both';
      const allowVertical = orientation === 'vertical' || orientation === 'both';

      let nextIndex: number;
      const focusedIndex =
        typeof document !== 'undefined'
          ? itemRefs.current.findIndex((node) => node !== null && node === document.activeElement)
          : -1;
      const current = focusedIndex >= 0 ? focusedIndex : tabStopIndex;

      if (
        (event.key === 'ArrowRight' && allowHorizontal) ||
        (event.key === 'ArrowDown' && allowVertical)
      ) {
        nextIndex = findNextEnabledIndex(count, current, 1, isDisabled, loop);
      } else if (
        (event.key === 'ArrowLeft' && allowHorizontal) ||
        (event.key === 'ArrowUp' && allowVertical)
      ) {
        nextIndex = findNextEnabledIndex(count, current, -1, isDisabled, loop);
      } else if (event.key === 'Home') {
        nextIndex = findBoundaryEnabledIndex(count, 'first', isDisabled);
      } else if (event.key === 'End') {
        nextIndex = findBoundaryEnabledIndex(count, 'last', isDisabled);
      } else {
        return;
      }

      if (nextIndex < 0) return;
      event.preventDefault();
      itemRefs.current[nextIndex]?.focus();
      onActiveIndexChange?.(nextIndex);
    },
    [count, isDisabled, loop, onActiveIndexChange, orientation, tabStopIndex],
  );

  return {
    tabStopIndex,
    getItemProps,
    onKeyDown,
    focusItem,
  };
}
