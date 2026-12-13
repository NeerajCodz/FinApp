'use client';

import { useEffect } from 'react';

const TAB_KEY = 'finapp-docs-tab';

function selectTab(label: string) {
  document.querySelectorAll<HTMLElement>('[data-tabs]').forEach((group) => {
    const tabs = group.querySelectorAll<HTMLButtonElement>('[data-tab]');
    if (![...tabs].some((tab) => tab.dataset.tab === label)) return;
    tabs.forEach((tab) => {
      const selected = tab.dataset.tab === label;
      tab.setAttribute('aria-selected', String(selected));
      tab.setAttribute('tabindex', selected ? '0' : '-1');
    });
    group.querySelectorAll<HTMLElement>('[data-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== label;
    });
  });
}

function saveTabPreference(label: string) {
  try {
    localStorage.setItem(TAB_KEY, label);
  } catch {
    // Ignore.
  }
}

/**
 * Adds behaviour to statically rendered Markdown: copy buttons on code blocks, and code tabs
 * that stay in sync across the page (and remember the reader's language).
 */
export function DocEnhancer() {
  useEffect(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      if (saved) selectTab(saved);
    } catch {
      // Storage unavailable: tabs still work for this page.
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const copy = target.closest<HTMLButtonElement>('[data-copy]');
      if (copy) {
        const code = copy.closest('.code-block')?.querySelector('pre')?.textContent ?? '';
        void navigator.clipboard?.writeText(code).then(() => {
          copy.textContent = 'Copied';
          window.setTimeout(() => (copy.textContent = 'Copy'), 1500);
        });
        return;
      }
      const tab = target.closest<HTMLButtonElement>('[data-tab]');
      if (tab?.dataset.tab) {
        selectTab(tab.dataset.tab);
        saveTabPreference(tab.dataset.tab);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const target = event.target as HTMLElement | null;
      const tab = target?.closest<HTMLButtonElement>('[data-tab]');
      if (!tab) return;
      const group = tab.closest<HTMLElement>('[data-tabs]');
      if (!group) return;
      const tabs = Array.from(group.querySelectorAll<HTMLButtonElement>('[data-tab]'));
      const current = tabs.indexOf(tab);
      if (current < 0 || tabs.length === 0) return;
      event.preventDefault();
      const nextIndex =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      const nextTab = tabs[nextIndex];
      if (!nextTab?.dataset.tab) return;
      selectTab(nextTab.dataset.tab);
      nextTab.focus();
      saveTabPreference(nextTab.dataset.tab);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  return null;
}
