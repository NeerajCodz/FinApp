'use client';

import React, { useRef, useState } from 'react';
import { Filter } from 'lucide-react';
import { Popover } from './overlay';
import type { QuickFilterGroup } from '../quickFilters';
export type { QuickFilterGroup, QuickFilterOption } from '../quickFilters';

export function QuickFiltersPopover({ groups }: { groups: readonly QuickFilterGroup[] }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="quick-filters-popover-root">
      <button
        ref={triggerRef}
        type="button"
        className="quick-filters-popover-trigger"
        aria-label="Filter"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Filter size={15} aria-hidden="true" />
        <span>Filter</span>
      </button>
      <Popover
        visible={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        role="dialog"
        ariaLabel="Filters"
        autoFocus
        className="quick-filters-popover-popup"
      >
        <div className="quick-filters-popover-groups">
          {groups.map((group) => (
            <section className="quick-filters-popover-group" key={group.id}>
              <strong>{group.label}</strong>
              <div>
                {group.options.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={option.value === group.value}
                    onClick={() => group.onChange(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Popover>
    </div>
  );
}
