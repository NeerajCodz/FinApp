'use client';

import React from 'react';
import { Check, Copy } from 'lucide-react';
import { copyTextToClipboard } from '@/lib/clipboard';
import { tokenize, type TokenKind } from '@/lib/highlight';

const CLASS: Record<TokenKind, string | undefined> = {
  keyword: 'tok-k',
  string: 'tok-s',
  comment: 'tok-c',
  number: 'tok-n',
  tag: 'tok-t',
  text: undefined,
};

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="sc-code__copy"
      data-copied={copied}
      onClick={async () => setCopied(await copyTextToClipboard(text))}
      aria-label={copied ? 'Copied' : `${label} to clipboard`}
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  );
}

export function CodeBlock({
  code,
  label,
  highlight = true,
}: {
  code: string;
  label?: string;
  highlight?: boolean;
}) {
  const tokens = React.useMemo(() => (highlight ? tokenize(code) : null), [code, highlight]);
  return (
    <div className="sc-code">
      {label ? <div className="sc-code__label">{label}</div> : null}
      <CopyButton text={code} />
      <pre tabIndex={0} aria-label={label ?? 'Code sample'}>
        <code>
          {tokens
            ? tokens.map((token, index) =>
                CLASS[token.kind] ? (
                  <span key={index} className={CLASS[token.kind]}>
                    {token.text}
                  </span>
                ) : (
                  <React.Fragment key={index}>{token.text}</React.Fragment>
                ),
              )
            : code}
        </code>
      </pre>
    </div>
  );
}
