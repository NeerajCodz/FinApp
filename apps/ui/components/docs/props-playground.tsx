'use client';

import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  buildPlaygroundSnippet,
  getInitialPlaygroundState,
  type PlaygroundSchema,
  type PlaygroundState,
} from '@/lib/playground';
import { CodeBlock } from './code-block';

export function PropsPlayground({
  schema,
  render,
}: {
  schema: PlaygroundSchema;
  render: (state: PlaygroundState) => React.ReactNode;
}) {
  const id = React.useId();
  const [state, setState] = React.useState<PlaygroundState>(() =>
    getInitialPlaygroundState(schema),
  );
  const set = (name: string, value: PlaygroundState[string]) =>
    setState((current) => ({ ...current, [name]: value }));
  const snippet = buildPlaygroundSnippet(schema, state);

  return (
    <div className="sc-playground">
      <div className="sc-preview__stage" aria-live="polite">
        {render(state)}
      </div>
      <form
        className="sc-playground__controls"
        aria-label={`${schema.componentName} props`}
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="sc-row" style={{ justifyContent: 'space-between' }}>
          <strong style={{ fontSize: 13 }}>Props</strong>
          <button
            type="button"
            className="sc-link-btn"
            onClick={() => setState(getInitialPlaygroundState(schema))}
          >
            <RotateCcw size={13} aria-hidden="true" /> Reset
          </button>
        </div>
        {schema.controls.map((control) => {
          const controlId = `${id}-${control.name}`;
          const value = state[control.name];
          if (control.kind === 'boolean') {
            return (
              <label
                key={control.name}
                className="sc-control sc-control--inline"
                htmlFor={controlId}
              >
                <span>{control.label}</span>
                <input
                  id={controlId}
                  type="checkbox"
                  checked={Boolean(value)}
                  onChange={(event) => set(control.name, event.target.checked)}
                />
              </label>
            );
          }
          if (control.kind === 'select') {
            return (
              <label key={control.name} className="sc-control" htmlFor={controlId}>
                <span>{control.label}</span>
                <select
                  id={controlId}
                  value={String(value)}
                  onChange={(event) => set(control.name, event.target.value)}
                >
                  {control.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            );
          }
          if (control.kind === 'number') {
            return (
              <label key={control.name} className="sc-control" htmlFor={controlId}>
                <span>
                  {control.label} <output>{String(value)}</output>
                </span>
                <input
                  id={controlId}
                  type="range"
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={Number(value)}
                  onChange={(event) => set(control.name, Number(event.target.value))}
                />
              </label>
            );
          }
          return (
            <label key={control.name} className="sc-control" htmlFor={controlId}>
              <span>{control.label}</span>
              <input
                id={controlId}
                type="text"
                value={String(value)}
                onChange={(event) => set(control.name, event.target.value)}
              />
            </label>
          );
        })}
      </form>
      <div className="sc-playground__code">
        <CodeBlock code={snippet} label="Generated JSX" />
      </div>
    </div>
  );
}
