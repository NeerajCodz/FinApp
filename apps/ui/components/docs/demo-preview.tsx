'use client';

import React from 'react';
import { Monitor, Moon, Smartphone, Sun, SunMoon } from 'lucide-react';
import type { ThemeMode } from '@finapp/ui/tokens';
import { CodeBlock } from './code-block';
import { ThemedFrame } from './themed-frame';

type Tab = 'preview' | 'code';

/** Preview and Code tabs, with a phone-width viewport and a per-demo light or dark override. */
export function DemoPreview({
  code,
  children,
  stretch = false,
  label = 'Example',
  defaultViewport = 'desktop',
}: {
  code: string;
  children: React.ReactNode;
  stretch?: boolean;
  label?: string;
  defaultViewport?: 'desktop' | 'mobile';
}) {
  const id = React.useId();
  const [tab, setTab] = React.useState<Tab>('preview');
  const [viewport, setViewport] = React.useState(defaultViewport);
  const [mode, setMode] = React.useState<ThemeMode | 'inherit'>('inherit');

  return (
    <div className="sc-preview">
      <div className="sc-preview__bar">
        <div className="sc-tabs" role="tablist" aria-label={`${label} view`}>
          {(['preview', 'code'] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`${id}-${value}-tab`}
              aria-controls={`${id}-${value}`}
              aria-selected={tab === value}
              onClick={() => setTab(value)}
            >
              {value === 'preview' ? 'Preview' : 'Code'}
            </button>
          ))}
        </div>
        {tab === 'preview' ? (
          <div className="sc-row" style={{ gap: 6 }}>
            <div className="sc-theme-switch" role="group" aria-label="Preview theme">
              {(
                [
                  ['inherit', 'Site theme', SunMoon],
                  ['light', 'Light', Sun],
                  ['dark', 'Dark', Moon],
                ] as const
              ).map(([value, title, Icon]) => (
                <button
                  key={value}
                  type="button"
                  aria-label={`Preview in ${title.toLowerCase()}`}
                  title={title}
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                >
                  <Icon size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="sc-theme-switch" role="group" aria-label="Preview width">
              {(
                [
                  ['desktop', 'Full width', Monitor],
                  ['mobile', 'Phone width', Smartphone],
                ] as const
              ).map(([value, title, Icon]) => (
                <button
                  key={value}
                  type="button"
                  aria-label={title}
                  title={title}
                  aria-pressed={viewport === value}
                  onClick={() => setViewport(value)}
                >
                  <Icon size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {tab === 'preview' ? (
        <div id={`${id}-preview`} role="tabpanel" aria-labelledby={`${id}-preview-tab`}>
          <ThemedFrame mode={mode}>
            <div
              className="sc-preview__stage"
              data-align={stretch || viewport === 'mobile' ? 'stretch' : undefined}
              data-viewport={viewport}
            >
              {viewport === 'mobile' ? <div className="sc-viewport">{children}</div> : children}
            </div>
          </ThemedFrame>
        </div>
      ) : (
        <div id={`${id}-code`} role="tabpanel" aria-labelledby={`${id}-code-tab`}>
          <CodeBlock code={code} />
        </div>
      )}
    </div>
  );
}
