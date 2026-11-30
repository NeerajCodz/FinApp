import { CATALOG, type PropDoc } from './catalog';

/**
 * React Native docs. `@finapp/ui/native` mirrors the web primitives (same names and props, with
 * `onPress` and React Native styles), so parity entries reuse the web catalog's props. The
 * native-only exports are documented here. `native.test.ts` checks this against the source.
 */

export interface NativeOnlyEntry {
  name: string;
  source: string;
  description: string;
  props: readonly PropDoc[];
  usage: string;
}

export const NATIVE_ONLY: readonly NativeOnlyEntry[] = [
  {
    name: 'FilterSheet',
    source: 'packages/ui/src/native/FilterSheet.tsx',
    description:
      'Filter chip that opens a bottom sheet of options (the native FilterOptionPopover).',
    props: [
      { name: 'label', type: 'string', description: 'Filter name.', required: true },
      { name: 'options', type: 'FilterSheetOption[]', description: 'Choices.', required: true },
      { name: 'value', type: 'string', description: 'Selected value.', required: true },
      {
        name: 'onChange',
        type: '(value: string) => void',
        description: 'Called on choose.',
        required: true,
      },
      { name: 'title', type: 'string', description: 'Sheet heading.', defaultValue: 'label' },
    ],
    usage: `<FilterSheet label="Type" value={type} onChange={setType}
  options={[{ label: 'All', value: 'all' }, { label: 'Expense', value: 'expense' }]} />`,
  },
  {
    name: 'showToast',
    source: 'packages/ui/src/native/toast.tsx',
    description:
      'Imperative toasts with a tone and an optional action; announced to screen readers. Mount ToastViewport once.',
    props: [
      { name: 'title', type: 'string', description: 'Headline.', required: true },
      { name: 'description', type: 'string', description: 'Body.' },
      { name: 'tone', type: "'success' | 'error' | 'info'", description: 'Tone.' },
      { name: 'action', type: '{ label; onPress }', description: 'Inline action, e.g. Undo.' },
    ],
    usage: `import { showToast, ToastViewport } from '@finapp/ui/native';

<ToastViewport bottomInset={insets.bottom} />
showToast({ title: 'Expense deleted', tone: 'info', action: { label: 'Undo', onPress: undo } });`,
  },
  {
    name: 'ToastViewport',
    source: 'packages/ui/src/native/toast.tsx',
    description:
      'Renders queued toasts (the last three). Also exports dismissToast and hasToastViewport.',
    props: [
      { name: 'bottomInset', type: 'number', description: 'Safe-area inset.', defaultValue: '0' },
    ],
    usage: '<ToastViewport bottomInset={insets.bottom} />',
  },
  {
    name: 'QuickFiltersPopover',
    source: 'packages/ui/src/native/QuickFiltersPopover.tsx',
    description:
      'Filter button that opens a sheet of chip groups (type, account, category…); each group is single-select.',
    props: [
      {
        name: 'groups',
        type: 'QuickFilterGroup[]',
        description: '{ id, label, options, value, onChange } per group.',
        required: true,
      },
    ],
    usage: `<QuickFiltersPopover groups={[
  { id: 'type', label: 'Type', value: type, onChange: setType,
    options: [{ label: 'All', value: 'all' }, { label: 'Expense', value: 'expense' }] },
]} />`,
  },
  {
    name: 'CountUp',
    source: 'packages/ui/src/native/visual.tsx',
    description: 'Animated number that counts to its value.',
    props: [
      { name: 'value', type: 'number', description: 'Target value.', required: true },
      {
        name: 'format',
        type: '(value: number) => string',
        description: 'Display text.',
        required: true,
      },
      { name: 'duration', type: 'number', description: 'Milliseconds.', defaultValue: '600' },
    ],
    usage: '<CountUp value={balance} format={(v) => formatMoney(v, "INR")} />',
  },
  {
    name: 'toneColor',
    source: 'packages/ui/src/native/visual.tsx',
    description: 'Resolves a VisualTone to its token colour.',
    props: [
      { name: 'tokens', type: 'ThemeTokens', description: 'From useTheme().', required: true },
      { name: 'tone', type: 'VisualTone', description: 'Tone name.', required: true },
    ],
    usage: 'const color = toneColor(tokens, "income");',
  },
  {
    name: 'PressableScale',
    source: 'packages/ui/src/native/motion.tsx',
    description: 'Pressable that scales down slightly while pressed (respects reduced motion).',
    props: [
      { name: 'scaleTo', type: 'number', description: 'Pressed scale.', defaultValue: '0.97' },
      { name: '...PressableProps', type: 'PressableProps', description: 'Any Pressable prop.' },
    ],
    usage: '<PressableScale onPress={open}><AccountCard … /></PressableScale>',
  },
  {
    name: 'Pressable',
    source: 'packages/ui/src/native/Pressable.tsx',
    description:
      "React Native's Pressable with function styles resolved, so NativeWind keeps the row layout. Import it instead of the react-native one.",
    props: [
      {
        name: 'style',
        type: 'StyleProp<ViewStyle> | ((state) => StyleProp<ViewStyle>)',
        description: 'Plain style, or a function of { pressed, hovered }.',
      },
      {
        name: 'children',
        type: 'ReactNode | ((state) => ReactNode)',
        description: 'Content, or a function of { pressed, hovered }.',
      },
      { name: '...PressableProps', type: 'PressableProps', description: 'Any Pressable prop.' },
    ],
    usage: `import { Pressable } from '@finapp/ui/native';

<Pressable onPress={open} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
  …
</Pressable>`,
  },
  {
    name: 'FadeIn',
    source: 'packages/ui/src/native/motion.tsx',
    description: 'Staggered fade and rise for list items.',
    props: [
      { name: 'index', type: 'number', description: 'Stagger position.', defaultValue: '0' },
      { name: 'distance', type: 'number', description: 'Rise in px.', defaultValue: '12' },
    ],
    usage: 'items.map((item, i) => <FadeIn key={item.id} index={i}>…</FadeIn>)',
  },
  {
    name: 'useReducedMotion',
    source: 'packages/ui/src/native/motion.tsx',
    description: 'True when the OS asks for reduced motion.',
    props: [],
    usage: 'const reduced = useReducedMotion();',
  },
  {
    name: 'getTouchTargetStyle',
    source: 'packages/ui/src/native/touch-target.ts',
    description: 'Merges a 44 by 44 minimum touch target into a style.',
    props: [{ name: 'style', type: 'ViewStyle', description: 'Base style.', defaultValue: '{}' }],
    usage: '<Pressable style={getTouchTargetStyle({ padding: 8 })} />',
  },
];

/** Feature modules that ship native screens alongside the web ones. */
export const NATIVE_MODULES: readonly { path: string; description: string }[] = [
  {
    path: '@finapp/ui/finance',
    description:
      'Accounts, transactions, groups, splits, goals, people and settings screens, plus the short add-transaction form parts (AttachmentStrip, PickerSheet).',
  },
  { path: '@finapp/ui/home', description: 'Home dashboard sections.' },
  {
    path: '@finapp/ui/activity',
    description:
      'Activity header, summary, top categories, transaction list, filters and the date range popover.',
  },
  {
    path: '@finapp/ui/analytics',
    description:
      'Spending, cash flow, breakdown and insight charts, plus the analytics header, filters, summary and chart panel.',
  },
  { path: '@finapp/ui/charts', description: 'The chart family drawn with react-native-svg.' },
  { path: '@finapp/ui/chat', description: 'Chat thread and voice messages.' },
  {
    path: '@finapp/ui/ai',
    description:
      'FinAI assistant screen, steps, markdown and surfaces. The empty chat shows the FINAI_STARTERS tiles from @finapp/ui/ai/finai.',
  },
  { path: '@finapp/ui/illustrations', description: 'The same scenes drawn with react-native-svg.' },
  { path: '@finapp/ui/icons/native', description: 'The FinApp icon set with a weight prop.' },
];

/** Catalog entries that also ship on native (same export names). */
export function nativeParityEntries() {
  return CATALOG.filter((entry) => entry.native && entry.importPath === '@finapp/ui/web');
}

export function nativeUsage(exportName: string): string {
  return `import { ${exportName} } from '@finapp/ui/native';`;
}

/** Differences that apply to every parity component. */
export const NATIVE_DIFFERENCES: readonly string[] = [
  'Press handlers are onPress (the web Button also accepts onPress, so shared code can use it).',
  'Styles are React Native StyleProp values; there is no className.',
  'Accessibility uses accessibilityLabel, accessibilityRole and accessibilityHint.',
  'Wrap the app in ThemeProvider from @finapp/ui/native; tokens come from useTheme().tokens.',
  'Fonts load through expo-font (Space Grotesk, Manrope, Source Serif 4).',
];
