'use client';

import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import type { ApiScope } from '@convex/publicApi/scopes';
import { filterScopeGroups, formatScopeActionLabel, toggleApiScope } from '@finapp/ui/finance';
import styles from './developer.module.css';

/** Shows a secret exactly once with a copy button. */
export function SecretReveal({
  label,
  value,
  onDone,
}: {
  label: string;
  value: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = React.useState(false);
  return (
    <div className={styles.secret} role="status">
      <strong>{label}</strong>
      <code>{value}</code>
      <p className={styles.note}>
        Copy it now. It is shown only once and FinApp stores only a hash of it.
      </p>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => setCopied(true));
          }}
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className={styles.secondary} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

/** Read/write checkboxes per resource. Write implies read, so checking write checks read. */
export function ScopePicker({
  value,
  onChange,
  allowed,
}: {
  value: ApiScope[];
  onChange: (next: ApiScope[]) => void;
  allowed?: readonly string[];
}) {
  const groups = filterScopeGroups(allowed);
  return (
    <div className={styles.scopes}>
      {groups.map((group) => (
        <fieldset key={group.resource} className={styles.scope}>
          <legend>{group.label}</legend>
          {group.scopes.map((scope) => (
            <label key={scope}>
              <input
                type="checkbox"
                checked={value.includes(scope)}
                onChange={(event) =>
                  onChange(toggleApiScope(value, scope, event.currentTarget.checked))
                }
              />
              {formatScopeActionLabel(scope)}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

export function ScopeChips({ scopes }: { scopes: readonly string[] }) {
  return (
    <div className={styles.chips}>
      {scopes.map((scope) => (
        <code key={scope}>{scope}</code>
      ))}
    </div>
  );
}
