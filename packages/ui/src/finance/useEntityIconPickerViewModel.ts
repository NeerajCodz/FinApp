import { useMemo, useState } from 'react';
import {
  allEmojiPickerOptions,
  emojiPickerCategories,
  getEmojiPickerOptions,
  getPopularEmojiOptions,
  getRecentEmojiOptions,
  recordRecentEmoji,
  type EmojiPickerOption,
} from './emoji-picker-data';
import { getIconPurpose, type IconPurpose } from './icon-picker-data';

export type EntityIconPickerMode = 'emoji' | 'lucide' | 'phosphor' | 'either' | 'all';
export type PickerKind = 'emoji' | 'lucide' | 'phosphor';

export type EntityIconPickerProps = {
  mode: EntityIconPickerMode;
  value?: string;
  onChange: (value?: string) => void;
  compact?: boolean;
  allowClear?: boolean;
  label?: string;
};

export type IconCatalogEntry<TIcon = unknown> = {
  name: string;
  searchText: string;
  purpose: IconPurpose;
  Icon: TIcon;
};

export const DEFAULT_ICON_PAGE_SIZE = 120;

export const emojiTabs = [
  { id: 'recent', label: 'Recent' },
  { id: 'popular', label: 'Popular' },
  ...emojiPickerCategories,
];

export function normalizeIconLookupKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function formatIconSearchText(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
}

export function buildIconCatalog<TIcon>(
  entries: readonly (readonly [string, unknown])[],
  isValidIcon: (name: string, icon: unknown) => boolean,
): IconCatalogEntry<TIcon>[] {
  return entries
    .filter(([name, icon]) => isValidIcon(name, icon))
    .map(([name, icon]) => ({
      name,
      searchText: formatIconSearchText(name),
      purpose: getIconPurpose(name),
      Icon: icon as TIcon,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function buildIconLookup<TIcon>(
  catalog: readonly IconCatalogEntry<TIcon>[],
): Record<string, TIcon> {
  const lookup: Record<string, TIcon> = {};
  for (const { name, Icon } of catalog) {
    lookup[name] = Icon;
    lookup[normalizeIconLookupKey(name)] = Icon;
  }
  return lookup;
}

export function resolveIconComponent<TIcon>(
  lookup: Readonly<Record<string, TIcon>>,
  value: string,
  prefix?: string,
): TIcon | undefined {
  const name = prefix && value.startsWith(prefix) ? value.slice(prefix.length) : value;
  return lookup[name] ?? lookup[normalizeIconLookupKey(name)];
}

export function filterEmojiOptions(
  activeCategory: string,
  search: string,
  recentOptions: readonly EmojiPickerOption[] = getRecentEmojiOptions(),
): EmojiPickerOption[] {
  const needle = search.trim().toLowerCase();
  const options = needle
    ? allEmojiPickerOptions
    : activeCategory === 'recent'
      ? recentOptions.length
        ? [...recentOptions]
        : getPopularEmojiOptions()
      : activeCategory === 'popular'
        ? getPopularEmojiOptions()
        : activeCategory === 'all'
          ? allEmojiPickerOptions
          : getEmojiPickerOptions(activeCategory);
  return needle
    ? options.filter((emoji) => emoji.searchText.includes(needle) || emoji.native.includes(needle))
    : options;
}

export function filterIconCatalog<TIcon>(
  catalog: readonly IconCatalogEntry<TIcon>[],
  activeIconPurpose: IconPurpose,
  search: string,
): IconCatalogEntry<TIcon>[] {
  const needle = search.trim().toLowerCase();
  return catalog.filter((icon) =>
    needle
      ? icon.searchText.includes(needle)
      : activeIconPurpose === 'all' || icon.purpose === activeIconPurpose,
  );
}

export function resolveInitialPickerKind(mode: EntityIconPickerMode): PickerKind {
  return mode === 'emoji' ? 'emoji' : mode === 'phosphor' ? 'phosphor' : 'lucide';
}

export function resolveOpenedPickerKind(mode: EntityIconPickerMode, value?: string): PickerKind {
  if (mode === 'either' || mode === 'all') {
    return value?.startsWith('phosphor:')
      ? 'phosphor'
      : value?.startsWith('lucide:')
        ? 'lucide'
        : 'emoji';
  }
  return mode;
}

export function resolveEntityIconTriggerLabel({
  mode,
  value,
  label,
  emojiAwareTriggerLabel = true,
}: {
  mode: EntityIconPickerMode;
  value?: string;
  label?: string;
  emojiAwareTriggerLabel?: boolean;
}): string {
  if (label !== undefined) return label;
  if (!emojiAwareTriggerLabel) {
    return value ? 'Change icon' : 'Choose icon';
  }
  return value
    ? mode === 'emoji'
      ? 'Change emoji'
      : 'Change icon'
    : mode === 'emoji'
      ? 'Choose emoji'
      : 'Choose icon';
}

export function resolvePickerSheetTitle(mode: EntityIconPickerMode): string {
  return mode === 'emoji'
    ? 'Choose an emoji'
    : mode === 'phosphor'
      ? 'Choose a Phosphor icon'
      : mode === 'lucide'
        ? 'Choose a Lucide icon'
        : 'Choose an emoji or icon';
}

export type UseEntityIconPickerViewModelOptions<TLucide, TPhosphor> = {
  mode: EntityIconPickerMode;
  value?: string;
  onChange: (value?: string) => void;
  label?: string;
  lucideIcons: readonly IconCatalogEntry<TLucide>[];
  phosphorIcons: readonly IconCatalogEntry<TPhosphor>[];
  emojiAwareTriggerLabel?: boolean;
  pageSize?: number;
};

export function useEntityIconPickerViewModel<TLucide, TPhosphor>({
  mode,
  value,
  onChange,
  label,
  lucideIcons,
  phosphorIcons,
  emojiAwareTriggerLabel = true,
  pageSize = DEFAULT_ICON_PAGE_SIZE,
}: UseEntityIconPickerViewModelOptions<TLucide, TPhosphor>) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<PickerKind>(() => resolveInitialPickerKind(mode));
  const [activeCategory, setActiveCategory] = useState('recent');
  const [activeIconPurpose, setActiveIconPurpose] = useState<IconPurpose>('finance');
  const [visibleIconCount, setVisibleIconCount] = useState(pageSize);

  const triggerLabel = resolveEntityIconTriggerLabel({
    mode,
    value,
    label,
    emojiAwareTriggerLabel,
  });
  const buttonLabel = resolveEntityIconTriggerLabel({
    mode,
    value,
    label,
    emojiAwareTriggerLabel: true,
  });
  const sheetTitle = resolvePickerSheetTitle(mode);

  const matchingEmojis = useMemo(
    () => filterEmojiOptions(activeCategory, search),
    [activeCategory, search],
  );
  const matchingIcons = useMemo(
    () => filterIconCatalog(lucideIcons, activeIconPurpose, search),
    [lucideIcons, activeIconPurpose, search],
  );
  const matchingPhosphorIcons = useMemo(
    () => filterIconCatalog(phosphorIcons, activeIconPurpose, search),
    [phosphorIcons, activeIconPurpose, search],
  );

  const displayedIcons = matchingIcons.slice(0, visibleIconCount);
  const displayedPhosphorIcons = matchingPhosphorIcons.slice(0, visibleIconCount);
  const hasKindTabs = mode === 'either' || mode === 'all';
  const kindChoices: readonly PickerKind[] =
    mode === 'all' ? ['emoji', 'lucide', 'phosphor'] : ['emoji', 'lucide'];

  function openPicker() {
    setKind(resolveOpenedPickerKind(mode, value));
    setActiveCategory(getRecentEmojiOptions().length ? 'recent' : 'popular');
    setActiveIconPurpose('finance');
    setVisibleIconCount(pageSize);
    setOpen(true);
  }

  function closePicker() {
    setOpen(false);
    setSearch('');
  }

  function select(nextValue?: string) {
    if (nextValue && !nextValue.startsWith('lucide:') && !nextValue.startsWith('phosphor:')) {
      recordRecentEmoji(nextValue);
    }
    onChange(nextValue);
    setOpen(false);
    setSearch('');
  }

  function changeKind(nextKind: PickerKind) {
    setKind(nextKind);
    setSearch('');
    setVisibleIconCount(pageSize);
    setActiveCategory(getRecentEmojiOptions().length ? 'recent' : 'popular');
    setActiveIconPurpose('finance');
  }

  function handleSearchChange(nextSearch: string) {
    setSearch(nextSearch);
    setVisibleIconCount(pageSize);
  }

  function selectIconPurpose(purpose: IconPurpose) {
    setActiveIconPurpose(purpose);
    setSearch('');
    setVisibleIconCount(pageSize);
  }

  function selectEmojiCategory(categoryId: string) {
    setActiveCategory(categoryId);
    setSearch('');
  }

  function showMoreIcons() {
    setVisibleIconCount((count) => count + pageSize);
  }

  return {
    open,
    search,
    kind,
    activeCategory,
    activeIconPurpose,
    visibleIconCount,
    triggerLabel,
    buttonLabel,
    sheetTitle,
    matchingEmojis,
    matchingIcons,
    matchingPhosphorIcons,
    displayedIcons,
    displayedPhosphorIcons,
    hasKindTabs,
    kindChoices,
    openPicker,
    closePicker,
    select,
    changeKind,
    handleSearchChange,
    selectIconPurpose,
    selectEmojiCategory,
    showMoreIcons,
  };
}
