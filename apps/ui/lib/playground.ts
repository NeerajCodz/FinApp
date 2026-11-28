import { CATALOG, type CatalogEntry, type PropDoc } from './catalog';

export type PlaygroundControl =
  | {
      name: string;
      label: string;
      kind: 'select';
      options: readonly string[];
      defaultValue: string;
    }
  | { name: string; label: string; kind: 'boolean'; defaultValue: boolean }
  | {
      name: string;
      label: string;
      kind: 'number';
      min: number;
      max: number;
      step: number;
      defaultValue: number;
    }
  | { name: string; label: string; kind: 'text'; defaultValue: string };

export type PlaygroundValue = string | boolean | number;
export type PlaygroundState = Record<string, PlaygroundValue>;

export interface PlaygroundSchema {
  slug: string;
  componentName: string;
  importPath: string;
  /** A text control rendered as the element's children instead of a prop. */
  childrenProp?: string;
  /** Non-primitive props the demo always passes, shown verbatim in the snippet. */
  fixedProps?: string;
  controls: readonly PlaygroundControl[];
}

interface Override {
  /** Default values for derived controls (and children text). */
  defaults?: PlaygroundState;
  /** Ranges for number controls. */
  ranges?: Record<string, { min: number; max: number; step?: number }>;
  /** Props never offered as controls. */
  exclude?: readonly string[];
  /** Adds a text control rendered as children. */
  children?: { label: string; defaultValue: string };
  fixedProps?: string;
}

/** Per-entry tuning; everything else is derived from the catalog's prop types. */
export const PLAYGROUND_OVERRIDES: Readonly<Record<string, Override>> = {
  button: { children: { label: 'Label', defaultValue: 'Add expense' }, exclude: ['onClick'] },
  'icon-button': { defaults: { label: 'Add' }, fixedProps: 'children={<Plus size={18} />}' },
  toggle: { children: { label: 'Label', defaultValue: 'Hide balances' } },
  input: { defaults: { placeholder: 'Coffee with Sam', type: 'text' } },
  label: { children: { label: 'Text', defaultValue: 'Merchant' }, exclude: ['htmlFor'] },
  textarea: { defaults: { rows: 3 }, ranges: { rows: { min: 2, max: 8 } } },
  'input-otp': {
    defaults: { length: 6, label: 'Verification code' },
    ranges: { length: { min: 4, max: 8 } },
  },
  checkbox: { defaults: { label: 'Include in total', checked: true } },
  switch: { defaults: { label: 'Round-up savings', value: true } },
  slider: {
    defaults: { value: 40, min: 0, max: 100, step: 5, label: 'Monthly limit' },
    ranges: {
      value: { min: 0, max: 100 },
      min: { min: 0, max: 50 },
      max: { min: 60, max: 200 },
      step: { min: 1, max: 20 },
    },
  },
  select: { defaults: { label: 'Account', placeholder: 'Choose an account' } },
  combobox: { defaults: { label: 'Category', placeholder: 'Search categories' } },
  card: { children: { label: 'Content', defaultValue: 'Monthly summary' } },
  badge: { children: { label: 'Text', defaultValue: 'Recurring' } },
  avatar: {
    defaults: { initials: 'AK', avatarId: 'AV12', size: 56 },
    ranges: { size: { min: 24, max: 120, step: 4 } },
  },
  kbd: { children: { label: 'Key', defaultValue: '⌘K' } },
  marker: { children: { label: 'Text', defaultValue: 'Groceries' } },
  item: { defaults: { title: 'HDFC Savings', description: 'Updated today' } },
  typography: {
    children: { label: 'Text', defaultValue: 'Money, in sync' },
    defaults: { variant: 'title' },
  },
  'aspect-ratio': { defaults: { ratio: 1.6 }, ranges: { ratio: { min: 0.5, max: 3, step: 0.1 } } },
  alert: {
    defaults: {
      title: 'Budget almost used',
      description: 'You have spent 85% of Dining this month.',
      variant: 'warning',
    },
  },
  progress: {
    defaults: { value: 62, height: 6 },
    ranges: { value: { min: 0, max: 100 }, height: { min: 2, max: 16 } },
  },
  skeleton: {
    defaults: { height: 18, rows: 4, avatar: true },
    ranges: { height: { min: 8, max: 64 }, rows: { min: 1, max: 8 } },
    exclude: ['width'],
  },
  spinner: { defaults: { size: 24 }, ranges: { size: { min: 12, max: 64, step: 2 } } },
  empty: { defaults: { title: 'No transactions yet', description: 'Add one to see it here.' } },
  toast: { defaults: { message: 'Expense saved' } },
  'thinking-orb': {
    defaults: { size: 40, caption: 'Reading your statement' },
    ranges: { size: { min: 16, max: 96, step: 4 } },
    exclude: ['label'],
  },
  attachment: {
    defaults: { name: 'receipt-may.pdf', sizeLabel: '240 KB', state: 'uploading', progress: 45 },
    ranges: { progress: { min: 0, max: 100, step: 5 } },
    exclude: ['mimeType'],
  },
  'alert-dialog': {
    defaults: { title: 'Delete account?', confirmLabel: 'Delete', destructive: true },
    exclude: ['visible'],
  },
  dialog: { defaults: { title: 'Edit transaction' }, exclude: ['visible'] },
  popover: { defaults: { visible: true } },
  tooltip: { defaults: { label: 'Synced 2 minutes ago' } },
  command: { defaults: { placeholder: 'Search transactions' } },
  tabs: { defaults: { label: 'Period' } },
  pagination: {
    defaults: { currentPage: 3, totalPages: 12 },
    ranges: { currentPage: { min: 1, max: 12 }, totalPages: { min: 1, max: 30 } },
  },
  resizable: {
    defaults: { initialSize: 40, minSize: 20, maxSize: 80, step: 5 },
    ranges: {
      initialSize: { min: 10, max: 90 },
      minSize: { min: 0, max: 40 },
      maxSize: { min: 60, max: 100 },
      step: { min: 1, max: 20 },
    },
  },
  collapsible: {
    defaults: { title: 'How are balances calculated?', defaultOpen: true },
  },
  message: {
    defaults: { text: 'Paid you back for dinner', author: 'Priya', status: 'read' },
    exclude: ['timestamp'],
  },
  bubble: {
    children: { label: 'Text', defaultValue: 'Splitting the cab?' },
    defaults: { author: 'Sam', alignment: 'received' },
    exclude: ['timestamp'],
  },
  'stat-tile': { defaults: { label: 'Spent this month', value: '₹42,180' } },
  'hero-card': { children: { label: 'Content', defaultValue: 'Net worth ₹8.4L' } },
  'icon-tile': { defaults: { size: 44 }, ranges: { size: { min: 28, max: 80, step: 4 } } },
  'status-pill': { defaults: { label: 'Settled', tone: 'income' } },
  sparkline: {
    defaults: { width: 120, height: 36 },
    ranges: { width: { min: 60, max: 240, step: 4 }, height: { min: 20, max: 80, step: 2 } },
  },
  'avatar-stack': { defaults: { max: 3, size: 32 }, ranges: { max: { min: 1, max: 6 } } },
  'profile-preview': { defaults: { displayName: 'Asha Kumar', username: 'asha', avatarId: 'AV7' } },
  'line-chart': { defaults: { height: 220 }, ranges: { height: { min: 120, max: 360, step: 10 } } },
  'column-chart': {
    defaults: { height: 240 },
    ranges: { height: { min: 120, max: 360, step: 10 }, highlightIndex: { min: 0, max: 5 } },
  },
  'donut-chart': {
    defaults: { size: 200, centerValue: '₹42k', centerLabel: 'Spent' },
    ranges: { size: { min: 120, max: 280, step: 10 } },
  },
  meter: {
    defaults: { value: 8400, max: 10000, label: 'Dining', detail: '₹8,400 of ₹10,000' },
    ranges: {
      value: { min: 0, max: 15000, step: 100 },
      max: { min: 1000, max: 20000, step: 500 },
      warnAt: { min: 0.1, max: 1, step: 0.05 },
    },
  },
  'ring-progress': {
    defaults: { value: 0.64, size: 96, stroke: 9, label: 'Goal progress' },
    ranges: {
      value: { min: 0, max: 1.2, step: 0.02 },
      size: { min: 48, max: 160, step: 4 },
      stroke: { min: 3, max: 16 },
    },
  },
  heatmap: { defaults: { cell: 22 }, ranges: { cell: { min: 12, max: 32 } } },
  'chart-sparkline': {
    defaults: { width: 160, height: 44, label: 'Spending trend' },
    ranges: { width: { min: 60, max: 240, step: 4 }, height: { min: 20, max: 80, step: 2 } },
  },
  'analytics-bar-chart': { ranges: { highlightIndex: { min: 0, max: 6 } } },
  carousel: { defaults: { loop: true, label: 'Cards' }, exclude: ['index', 'initialIndex'] },
  'button-group': { defaults: { label: 'Period' } },
  'toggle-group': {
    defaults: { label: 'Transaction type' },
    exclude: ['value', 'defaultValue', 'minSelected', 'maxSelected'],
  },
  menubar: { defaults: { ariaLabel: 'Ledger views' }, exclude: ['value', 'defaultValue'] },
  sidebar: { defaults: { label: 'Workspace' }, exclude: ['collapsed'] },
  'section-header': { defaults: { title: 'Recent activity' } },
  direction: { defaults: { dir: 'rtl' } },
  'data-table': { defaults: { emptyMessage: 'No rows' } },
  'segmented-bar': { defaults: { caption: 'Dinner split' } },
  'native-select': { defaults: { label: 'Category', value: 'food' } },
  'context-menu': { defaults: { menuLabel: 'Transaction actions' } },
  'onboarding-avatar-picker': { defaults: { label: 'Choose an avatar', selectedId: 'AV8' } },
  'ranked-bars': { defaults: { max: 0 }, ranges: { max: { min: 0, max: 20000, step: 500 } } },
  'cash-flow-chart': { defaults: { currency: 'INR', timeZone: 'Asia/Kolkata' } },
  'breakdown-donut': { defaults: { currency: 'INR' } },
  'theme-provider': { defaults: { forcedMode: 'dark' } },
};

const PRESS_HANDLER = /^\(.*\)\s*=>/;
const LITERAL_UNION = /^'[^']*'(\s*\|\s*'[^']*')*$/;
const DEFAULT_RANGE = { min: 0, max: 100, step: 1 };

function parseLiteralUnion(type: string): string[] | null {
  if (!LITERAL_UNION.test(type.trim())) return null;
  return type.split('|').map((part) => part.trim().slice(1, -1));
}

function unquote(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /^'(.*)'$/.exec(value.trim());
  return match ? match[1] : value;
}

const titleCase = (name: string) =>
  name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

/** Turns one documented prop into a control, or null when it is not a primitive. */
export function controlFromProp(prop: PropDoc, override: Override = {}): PlaygroundControl | null {
  if (override.exclude?.includes(prop.name)) return null;
  if (PRESS_HANDLER.test(prop.type)) return null;
  const label = titleCase(prop.name);
  const preset = override.defaults?.[prop.name];
  const options = parseLiteralUnion(prop.type);
  if (options) {
    const fallback = unquote(prop.defaultValue);
    const defaultValue =
      typeof preset === 'string' && options.includes(preset)
        ? preset
        : fallback && options.includes(fallback)
          ? fallback
          : options[0]!;
    return { name: prop.name, label, kind: 'select', options, defaultValue };
  }
  if (prop.type === 'boolean') {
    const defaultValue = typeof preset === 'boolean' ? preset : prop.defaultValue === 'true';
    return { name: prop.name, label, kind: 'boolean', defaultValue };
  }
  if (prop.type === 'number') {
    const range = { ...DEFAULT_RANGE, ...override.ranges?.[prop.name] };
    const parsed = Number(prop.defaultValue);
    const defaultValue =
      typeof preset === 'number' ? preset : Number.isFinite(parsed) ? parsed : range.min;
    return { name: prop.name, label, kind: 'number', ...range, defaultValue };
  }
  if (prop.type === 'string' || (prop.type === 'React.ReactNode' && preset !== undefined)) {
    if (preset === undefined && !prop.required) return null;
    const defaultValue = typeof preset === 'string' ? preset : (unquote(prop.defaultValue) ?? '');
    return { name: prop.name, label, kind: 'text', defaultValue };
  }
  return null;
}

/** The playground for an entry, or null when it has nothing to tweak. */
export function buildPlaygroundSchema(entry: CatalogEntry): PlaygroundSchema | null {
  const override = PLAYGROUND_OVERRIDES[entry.slug] ?? {};
  const controls: PlaygroundControl[] = [];
  if (override.children) {
    controls.push({
      name: 'children',
      label: override.children.label,
      kind: 'text',
      defaultValue: override.children.defaultValue,
    });
  }
  for (const prop of entry.props) {
    if (prop.name === 'children' || prop.name === 'className' || prop.name === 'style') continue;
    const control = controlFromProp(prop, override);
    if (control) controls.push(control);
  }
  if (controls.length === 0) return null;
  return {
    slug: entry.slug,
    componentName: entry.exports[0]!,
    importPath: entry.importPath,
    childrenProp: override.children ? 'children' : undefined,
    fixedProps: override.fixedProps,
    controls,
  };
}

const schemaCache = new Map<string, PlaygroundSchema | null>();
export function getPlaygroundSchema(slug: string): PlaygroundSchema | null {
  if (!schemaCache.has(slug)) {
    const entry = CATALOG.find((item) => item.slug === slug);
    schemaCache.set(slug, entry ? buildPlaygroundSchema(entry) : null);
  }
  return schemaCache.get(slug) ?? null;
}

export function hasPropsPlayground(slug: string): boolean {
  return getPlaygroundSchema(slug) !== null;
}

export function getInitialPlaygroundState(schema: PlaygroundSchema): PlaygroundState {
  return Object.fromEntries(schema.controls.map((control) => [control.name, control.defaultValue]));
}

const escapeAttribute = (value: string) => value.replace(/"/g, '&quot;');

/** JSX attributes for every control that differs from the component's own default. */
export function serializeJsxProps(schema: PlaygroundSchema, state: PlaygroundState): string {
  const entry = CATALOG.find((item) => item.slug === schema.slug);
  const declaredDefault = (name: string) =>
    unquote(entry?.props.find((prop) => prop.name === name)?.defaultValue);
  const props: string[] = [];
  for (const control of schema.controls) {
    if (control.name === schema.childrenProp) continue;
    const value = state[control.name];
    if (value === undefined) continue;
    const fallback = declaredDefault(control.name);
    if (typeof value === 'boolean') {
      if (value && fallback !== 'true') props.push(control.name);
      else if (!value && fallback === 'true') props.push(`${control.name}={false}`);
    } else if (typeof value === 'number') {
      if (String(value) !== fallback) props.push(`${control.name}={${value}}`);
    } else if (value.length > 0 && value !== fallback) {
      props.push(`${control.name}="${escapeAttribute(value)}"`);
    }
  }
  if (schema.fixedProps) props.push(schema.fixedProps);
  return props.join(' ');
}

export function buildPlaygroundSnippet(schema: PlaygroundSchema, state: PlaygroundState): string {
  const attributes = serializeJsxProps(schema, state);
  const chunk = attributes ? ` ${attributes}` : '';
  const children = schema.childrenProp ? String(state[schema.childrenProp] ?? '') : null;
  const element =
    children !== null
      ? `<${schema.componentName}${chunk}>${children}</${schema.componentName}>`
      : `<${schema.componentName}${chunk} />`;
  return `import { ${schema.componentName} } from '${schema.importPath}';\n\nexport function Example() {\n  return ${element};\n}`;
}
