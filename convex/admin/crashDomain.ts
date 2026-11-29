/**
 * Crash reporting: pure helpers shared by the apps (capture) and the backend (ingest).
 *
 * - `scrubText` / `scrubStack` remove anything that could be user content before a report
 *   leaves the device (and again on the server): emails, amounts, long numbers, quoted strings,
 *   ids, URL query strings.
 * - `stripRoute` turns `/group/k57…/expenses` into `/group/:id/expenses`.
 * - `parseStack` / `fingerprint` group crashes by error name, normalized message and the top
 *   in-app stack frames.
 * - `detectSkew` flags a client and backend that don't speak the same API (the failure mode of
 *   Android 1.11.2 against a 1.10.1 backend: "Could not find public function").
 */
import { compareVersions } from '../shared/version';

export const CRASH_LIMITS = {
  name: 80,
  message: 500,
  stack: 8000,
  componentStack: 4000,
  route: 200,
  breadcrumbs: 20,
  breadcrumb: 60,
  short: 80,
} as const;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const CURRENCY_AMOUNT =
  /(?:[$€£¥₹₩₽₺₫₦₱]|\b(?:USD|EUR|GBP|INR|JPY|AUD|CAD|CHF|CNY|SGD|AED|Rs\.?))\s?-?\d[\d,.\s]*\d?/gi;
/** `12.50`, `1,234.5`; not versions (`1.11.2`) or `line:col`. Group 1 keeps the prefix. */
const DECIMAL_AMOUNT = /(^|[^\d.])(-?\d{1,3}(?:,\d{3})*[.,]\d{1,2})(?![\d.])/g;
const LONG_NUMBER = /\b\d{4,}\b/g;
const DOUBLE_QUOTED = /"[^"\n]{1,200}"/g;
const SINGLE_QUOTED = /'[^'\n]{1,200}'/g;
const BACKTICK_QUOTED = /`[^`\n]{1,200}`/g;
/** Convex ids and other long opaque tokens. */
const OPAQUE_ID = /\b[a-z0-9]{24,}\b/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const URL_QUERY = /(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g;
const USERNAME = /(^|\s)@[a-z0-9_]{3,32}\b/gi;

/**
 * Quoted text is usually a value (a form entry, a name), so it goes, except code identifiers:
 * property names (`'map'`) and Convex function paths (`'admin/crashes:report'`), which carry no
 * user content and are what makes "Could not find public function" diagnosable.
 */
const CODE_IDENTIFIER = /^[a-z_$][\w$]*(?:[./:][\w$]+)*$/;

function quoted(mark: string) {
  return (match: string) => {
    const inner = match.slice(1, -1);
    return inner.length <= 60 && CODE_IDENTIFIER.test(inner) ? match : `${mark}<str>${mark}`;
  };
}

/** Versions, OS names and device models: a short label of safe characters only. */
export function cleanLabel(value: unknown, max: number = CRASH_LIMITS.short): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value
    .replace(/[^A-Za-z0-9 ._()+/,-]/g, '')
    .trim()
    .slice(0, max);
  return clean || undefined;
}

/** Control characters (except tab and newline), built without a regex literal for lint. */
const CONTROL_CHARS = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(8)}${String.fromCharCode(11)}-${String.fromCharCode(31)}]`,
  'g',
);

function cap(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Removes user content from free text (error messages, breadcrumbs): emails, amounts, long
 * numbers, quoted strings (form values usually travel inside quotes), ids and usernames.
 */
export function scrubText(value: unknown, max: number = CRASH_LIMITS.message): string {
  if (typeof value !== 'string') return '';
  return cap(
    value
      .replace(URL_QUERY, '$1')
      .replace(EMAIL, '<email>')
      .replace(DOUBLE_QUOTED, quoted('"'))
      .replace(SINGLE_QUOTED, quoted("'"))
      .replace(BACKTICK_QUOTED, quoted('`'))
      .replace(UUID, '<id>')
      .replace(CURRENCY_AMOUNT, '<amount>')
      .replace(DECIMAL_AMOUNT, '$1<amount>')
      .replace(OPAQUE_ID, '<id>')
      .replace(LONG_NUMBER, '<num>')
      .replace(USERNAME, '$1@<user>')
      .replace(CONTROL_CHARS, '')
      .trim(),
    max,
  );
}

/**
 * Scrubs a stack trace but keeps what makes it useful: function names, file paths and
 * `:line:col`. Query strings, emails, quoted strings and amounts in the message line go.
 */
export function scrubStack(value: unknown, max: number = CRASH_LIMITS.stack): string {
  if (typeof value !== 'string') return '';
  const lines = value.split('\n').slice(0, 60);
  return cap(
    lines
      .map((line) => {
        const frame = /^\s*(at\s|[\w$.<>[\]]*@)/.test(line);
        const cleaned = line.replace(URL_QUERY, '$1').replace(EMAIL, '<email>');
        // Frame lines keep numbers (line:col); other lines (the message) get the full scrub.
        return frame
          ? cleaned.replace(DOUBLE_QUOTED, '"<str>"').replace(SINGLE_QUOTED, "'<str>'")
          : scrubText(cleaned, 400);
      })
      .join('\n'),
    max,
  );
}

/** `/group/k57abc…/expenses?tab=1` → `/group/:id/expenses`. */
export function stripRoute(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const path = value.split(/[?#]/, 1)[0] ?? '';
  return cap(
    path
      .split('/')
      .map((segment) => {
        if (!segment) return segment;
        if (/^\[.*\]$/.test(segment) || /^\(.*\)$/.test(segment)) return segment;
        if (/^@/.test(segment)) return ':user';
        if (/^\d+$/.test(segment)) return ':n';
        if (UUID.test(segment)) {
          UUID.lastIndex = 0;
          return ':id';
        }
        if (/^[A-Za-z0-9_-]{16,}$/.test(segment) && /\d/.test(segment)) return ':id';
        if (/%/.test(segment) || segment.length > 40) return ':value';
        return segment;
      })
      .join('/'),
    CRASH_LIMITS.route,
  );
}

/** Breadcrumbs are event kinds ("nav:/group/:id", "action:sync"); anything else is scrubbed. */
export function cleanBreadcrumbs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .slice(-CRASH_LIMITS.breadcrumbs)
    .map((item) => {
      const [kind = '', ...rest] = item.split(':');
      const detail = rest.join(':');
      const cleanKind = kind.replace(/[^a-z_.-]/gi, '').slice(0, 20);
      const cleanDetail = cleanKind === 'nav' ? stripRoute(detail) : scrubText(detail, 40);
      return cap(cleanDetail ? `${cleanKind}:${cleanDetail}` : cleanKind, CRASH_LIMITS.breadcrumb);
    })
    .filter(Boolean);
}

/**
 * The message with variable parts replaced, so the same bug groups together: numbers,
 * ids, quoted values and hex addresses become placeholders.
 */
export function normalizeMessage(message: string): string {
  return scrubText(message, 300)
    .replace(/<num>/g, '<n>')
    .replace(/0x[0-9a-f]+/gi, '<hex>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim();
}

export type StackFrame = {
  fn: string;
  /** Normalized source file: bundle hashes and origins removed. */
  file: string;
  line: number | null;
  column: number | null;
  inApp: boolean;
};

/** `https://x/_next/static/chunks/app/(finance)/page-3f2a1c.js` → `app/(finance)/page.js`. */
export function normalizeFile(file: string): string {
  let clean = file
    .replace(/^.*?:\/\/[^/]+/, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/?_next\/static\/chunks\//, '')
    .replace(/^webpack-internal:\/\/\/(\(\w+\)\/)?/, '')
    .replace(/^\.\//, '');
  // Content hashes in bundle names: page-3f2a1c9e.js, index.android.bundle?..., 123-abc.js
  clean = clean.replace(/[-.][0-9a-f]{6,}(?=\.(m?js|bundle)$)/i, '');
  clean = clean.replace(/^\d+(?=\.js$)/, '<chunk>');
  return cap(clean || '<anonymous>', 160);
}

const V8_FRAME = /^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/;
const V8_BARE = /^\s*at\s+(.+?)\s*$/;
const GECKO_FRAME = /^\s*([^@]*)@(.+?):(\d+):(\d+)\s*$/;

/** Parses V8/Hermes (`at fn (file:l:c)`) and Gecko/JSC (`fn@file:l:c`) stacks. */
export function parseStack(stack: string): StackFrame[] {
  const frames: StackFrame[] = [];
  for (const raw of stack.split('\n')) {
    const v8 = V8_FRAME.exec(raw);
    const gecko = v8 ? null : GECKO_FRAME.exec(raw);
    const match = v8 ?? gecko;
    if (match) {
      const fn = (match[1] ?? '').trim() || '<anonymous>';
      const file = normalizeFile(match[2] ?? '');
      frames.push({
        fn: cap(fn, 120),
        file,
        line: Number(match[3]) || null,
        column: Number(match[4]) || null,
        inApp: !/node_modules|react-dom|react-native\/|scheduler|<anonymous>|native code/.test(
          `${file} ${fn}`,
        ),
      });
      continue;
    }
    const bare = V8_BARE.exec(raw);
    if (bare && !/^\s*at\s*$/.test(raw))
      frames.push({
        fn: cap((bare[1] ?? '').trim(), 120),
        file: '<native>',
        line: null,
        column: null,
        inApp: false,
      });
  }
  return frames.slice(0, 50);
}

/** The frames used for grouping: the first three in-app frames (or the first three at all). */
export function topFrames(stack: string, count = 3): StackFrame[] {
  const frames = parseStack(stack);
  const inApp = frames.filter((frame) => frame.inApp);
  return (inApp.length ? inApp : frames).slice(0, count);
}

/** FNV-1a 64-bit (as two 32-bit halves) in hex: stable, sync and the same on every runtime. */
export function hash64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ input.length;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 16777619);
    h2 = Math.imul(h2 ^ code, 2246822519);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Groups crashes: error name + normalized message + top frames (function and file, without
 * line numbers, so a rebuild that shifts lines keeps the same group).
 */
export function fingerprint(input: { name: string; message: string; stack?: string }): string {
  const frames = topFrames(input.stack ?? '')
    .map((frame) => `${frame.fn}@${frame.file}`)
    .join('|');
  return hash64(`${input.name.trim() || 'Error'}\n${normalizeMessage(input.message)}\n${frames}`);
}

/** Convex errors that mean client and backend disagree about the API. */
const API_MISMATCH =
  /Could not find public function|ArgumentValidationError|Object contains extra field|Object is missing the required field|ReturnsValidationError|Found ID from wrong table|Value does not match validator/i;

export function isApiMismatch(message: string): boolean {
  return API_MISMATCH.test(message);
}

export type SkewKind =
  | 'none'
  /** Client older than the backend's minimum. */
  | 'client-too-old'
  /** Client released after the backend it talks to (newer minor/major): it may call functions
   *  that don't exist yet. */
  | 'client-ahead'
  /** The API version numbers differ. */
  | 'api-version'
  /** The error itself says the API doesn't match. */
  | 'api-mismatch';

export type SkewResult = { skew: boolean; kind: SkewKind; detail: string };

function minorOf(version: string): string {
  const match = /^(\d+)\.(\d+)/.exec(version);
  return match ? `${match[1]}.${match[2]}` : version;
}

export function detectSkew(input: {
  platform: string;
  clientVersion: string;
  /** The backend the client talks to (null when unknown). */
  backend: {
    version: string;
    apiVersion?: number;
    minimumMobileVersion?: string;
    minimumWebVersion?: string;
  } | null;
  clientApiVersion?: number;
  message?: string;
}): SkewResult {
  const { backend, clientVersion } = input;
  if (backend) {
    const minimum =
      input.platform === 'web' || input.platform === 'admin'
        ? backend.minimumWebVersion
        : backend.minimumMobileVersion;
    if (minimum && compareVersions(clientVersion, minimum) < 0)
      return {
        skew: true,
        kind: 'client-too-old',
        detail: `${input.platform} ${clientVersion} is below the minimum ${minimum} (backend ${backend.version})`,
      };
    if (
      input.clientApiVersion !== undefined &&
      backend.apiVersion !== undefined &&
      input.clientApiVersion !== backend.apiVersion
    )
      return {
        skew: true,
        kind: 'api-version',
        detail: `client API v${input.clientApiVersion}, backend API v${backend.apiVersion}`,
      };
    if (
      compareVersions(clientVersion, backend.version) > 0 &&
      minorOf(clientVersion) !== minorOf(backend.version)
    )
      return {
        skew: true,
        kind: 'client-ahead',
        detail: `${input.platform} ${clientVersion} is newer than backend ${backend.version}`,
      };
  }
  if (input.message && isApiMismatch(input.message))
    return {
      skew: true,
      kind: 'api-mismatch',
      detail: `API mismatch: ${input.platform} ${clientVersion} against backend ${backend?.version ?? 'unknown'}`,
    };
  return { skew: false, kind: 'none', detail: '' };
}
