/**
 * A tiny TSX/CSS tokenizer for code samples: enough to colour keywords, strings, comments,
 * numbers and JSX tags with theme tokens, without shipping a full highlighter.
 */

export type TokenKind = 'keyword' | 'string' | 'comment' | 'number' | 'tag' | 'text';

export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set([
  'import',
  'from',
  'export',
  'function',
  'return',
  'const',
  'let',
  'type',
  'interface',
  'if',
  'else',
  'new',
  'true',
  'false',
  'null',
  'undefined',
  'default',
  'async',
  'await',
]);

const PATTERN =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(<\/?[A-Za-z][\w.]*)|(\b\d[\d_]*(?:\.\d+)?n?\b)|(\b[A-Za-z_$][\w$]*\b)/g;

export function tokenize(code: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  const push = (kind: TokenKind, text: string) => {
    if (!text) return;
    const previous = tokens[tokens.length - 1];
    if (previous && previous.kind === kind && kind === 'text') previous.text += text;
    else tokens.push({ kind, text });
  };
  for (const match of code.matchAll(PATTERN)) {
    const index = match.index ?? 0;
    push('text', code.slice(last, index));
    const [whole, comment, string, tag, number, word] = match;
    if (comment) push('comment', comment);
    else if (string) push('string', string);
    else if (tag) push('tag', tag);
    else if (number) push('number', number);
    else if (word) push(KEYWORDS.has(word) ? 'keyword' : 'text', word);
    last = index + whole.length;
  }
  push('text', code.slice(last));
  return tokens;
}
