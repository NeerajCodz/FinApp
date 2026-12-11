'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as LucideIcons from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import * as PhosphorIcons from '@phosphor-icons/react';
import type { IconProps as PhosphorProps } from '@phosphor-icons/react';
import {
  Button,
  Input,
  Sheet,
  Text,
  Typography,
  useDialogFocus,
  useGridNavigation,
  useRovingFocus,
  useTheme,
  type GridCellFocusProps,
} from '@finapp/ui/web';
import {
  allEmojiPickerOptions,
  emojiPickerCategories,
  getEmojiPickerOptions,
  getPopularEmojiOptions,
  getRecentEmojiOptions,
  recordRecentEmoji,
  type EmojiPickerOption,
} from '../emoji-picker-data';
import { getIconPurpose, iconPurposeCategories, type IconPurpose } from '../icon-picker-data';

export type EntityIconPickerMode = 'emoji' | 'lucide' | 'phosphor' | 'either' | 'all';
type LucideIconComponent = React.ComponentType<LucideProps>;
type PhosphorIconComponent = React.ComponentType<PhosphorProps>;
type PickerKind = 'emoji' | 'lucide' | 'phosphor';

const emojiTabs = [
  { id: 'recent', label: 'Recent' },
  { id: 'popular', label: 'Popular' },
  ...emojiPickerCategories,
];

export type EntityIconPickerProps = {
  mode: EntityIconPickerMode;
  value?: string;
  onChange: (value?: string) => void;
  compact?: boolean;
  allowClear?: boolean;
  label?: string;
};

const lucideIcons = Object.entries(LucideIcons)
  .filter(
    ([name, icon]) =>
      /^[A-Z]/.test(name) &&
      name !== 'Icon' &&
      typeof icon === 'object' &&
      icon !== null &&
      '$$typeof' in icon,
  )
  .map(([name, icon]) => ({
    name,
    searchText: name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase(),
    purpose: getIconPurpose(name),
    Icon: icon as unknown as LucideIconComponent,
  }))
  .sort((left, right) => left.name.localeCompare(right.name));

const phosphorIcons = Object.entries(PhosphorIcons)
  .filter(
    ([name, icon]) =>
      /^[A-Z]/.test(name) &&
      name !== 'IconContext' &&
      name !== 'IconBase' &&
      typeof icon === 'object' &&
      icon !== null &&
      '$$typeof' in icon,
  )
  .map(([name, icon]) => ({
    name,
    searchText: name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase(),
    purpose: getIconPurpose(name),
    Icon: icon as unknown as PhosphorIconComponent,
  }))
  .sort((left, right) => left.name.localeCompare(right.name));

const phosphorIconsByName: Record<string, PhosphorIconComponent> = {};
for (const { name, Icon } of phosphorIcons) {
  phosphorIconsByName[name] = Icon;
  phosphorIconsByName[name.toLowerCase().replace(/[^a-z0-9]/g, '')] = Icon;
}

function phosphorComponentFor(value: string): PhosphorIconComponent | undefined {
  const name = value.slice('phosphor:'.length);
  return (
    phosphorIconsByName[name] ?? phosphorIconsByName[name.toLowerCase().replace(/[^a-z0-9]/g, '')]
  );
}

const iconsByName: Record<string, LucideIconComponent> = {};
for (const { name, Icon } of lucideIcons) {
  iconsByName[name] = Icon;
  iconsByName[name.toLowerCase().replace(/[^a-z0-9]/g, '')] = Icon;
}

function componentFor(value: string): LucideIconComponent | undefined {
  const name = value.startsWith('lucide:') ? value.slice('lucide:'.length) : value;
  return iconsByName[name] ?? iconsByName[name.toLowerCase().replace(/[^a-z0-9]/g, '')];
}

export function EntityIcon({
  value,
  size = 20,
  color,
}: {
  value?: string;
  size?: number;
  color?: string;
}) {
  const { tokens } = useTheme();
  if (!value) return null;
  const Phosphor = value.startsWith('phosphor:') ? phosphorComponentFor(value) : undefined;
  if (Phosphor)
    return (
      <Phosphor size={size} color={color ?? tokens.primary} weight="fill" aria-hidden="true" />
    );
  const Icon = componentFor(value);
  if (Icon) return <Icon size={size} color={color ?? tokens.primary} aria-hidden="true" />;
  if (value.startsWith('lucide:')) {
    const Fallback = iconsByName.CircleHelp;
    return Fallback ? (
      <Fallback size={size} color={color ?? tokens.primary} aria-hidden="true" />
    ) : null;
  }
  if (value.startsWith('phosphor:')) {
    const Fallback = iconsByName.CircleHelp;
    return Fallback ? (
      <Fallback size={size} color={color ?? tokens.primary} aria-hidden="true" />
    ) : null;
  }
  return (
    <span
      title={value}
      style={{
        maxWidth: size * 2,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontSize: size * 0.9,
        lineHeight: 1,
      }}
    >
      {value}
    </span>
  );
}

function IconTile({
  icon,
  selected,
  onSelect,
  cellFocus,
}: {
  icon: (typeof lucideIcons)[number];
  selected: boolean;
  onSelect: () => void;
  cellFocus: GridCellFocusProps<HTMLButtonElement>;
}) {
  const { tokens } = useTheme();
  const Icon = icon.Icon;
  return (
    <div role="gridcell" aria-selected={selected} style={{ minWidth: 0 }}>
      <button
        ref={cellFocus.ref}
        type="button"
        aria-label={icon.searchText}
        aria-pressed={selected}
        tabIndex={cellFocus.tabIndex}
        onFocus={cellFocus.onFocus}
        onClick={onSelect}
        style={{
          width: '100%',
          minWidth: 0,
          minHeight: 42,
          aspectRatio: '1',
          display: 'grid',
          placeItems: 'center',
          border: `1px solid ${selected ? tokens.primary : tokens.borderSubtle}`,
          borderRadius: 11,
          background: selected ? tokens.surfaceSubtle : tokens.surfaceRaised,
          color: tokens.primary,
          cursor: 'pointer',
        }}
      >
        <Icon size={20} color={tokens.primary} aria-hidden="true" />
      </button>
    </div>
  );
}

function EmojiTile({
  emoji,
  selectedValue,
  onSelect,
  cellFocus,
}: {
  emoji: EmojiPickerOption;
  selectedValue?: string;
  onSelect: (value: string) => void;
  cellFocus: GridCellFocusProps<HTMLButtonElement>;
}) {
  const { tokens } = useTheme();
  const [tonesOpen, setTonesOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const tonePanelRef = useRef<HTMLDivElement>(null);
  const selectedToneRef = useRef<HTMLButtonElement>(null);
  const [tonePosition, setTonePosition] = useState<{ top: number; left: number } | null>(null);
  const chosenTone = emoji.toneOptions.find((tone) => tone.native === selectedValue);
  const hasTones = emoji.toneOptions.length > 1;
  const chooseTone = (native: string) => {
    onSelect(native);
    setTonesOpen(false);
  };
  const toggleTones = () => {
    if (!hasTones) {
      chooseTone(emoji.native);
      return;
    }
    if (tonesOpen) {
      setTonesOpen(false);
      return;
    }
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const width = 208;
    const height = 44;
    setTonePosition({
      left: Math.max(
        8,
        Math.min(bounds.left + bounds.width / 2 - width / 2, window.innerWidth - width - 8),
      ),
      top: Math.max(8, Math.min(bounds.top - height - 5, window.innerHeight - height - 8)),
    });
    setTonesOpen(true);
  };
  useDialogFocus({
    open: tonesOpen && Boolean(tonePosition),
    containerRef: tonePanelRef,
    onClose: () => setTonesOpen(false),
    initialFocus: 'first-focusable',
    initialFocusRef: selectedToneRef,
    returnFocusRef: triggerRef,
  });
  useEffect(() => {
    if (!tonesOpen) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        (triggerRef.current?.contains(target) || tonePanelRef.current?.contains(target))
      ) {
        return;
      }
      setTonesOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [tonesOpen]);

  return (
    <div
      role="gridcell"
      aria-selected={Boolean(chosenTone)}
      style={{ position: 'relative', zIndex: tonesOpen ? 5 : 0, minWidth: 0 }}
    >
      <button
        ref={(node) => {
          triggerRef.current = node;
          cellFocus.ref(node);
        }}
        type="button"
        aria-label={`${emoji.native} ${emoji.name}${hasTones ? ', choose skin tone' : ''}`}
        aria-pressed={!!chosenTone}
        aria-haspopup={hasTones ? 'dialog' : undefined}
        aria-expanded={hasTones ? tonesOpen : undefined}
        tabIndex={cellFocus.tabIndex}
        onFocus={cellFocus.onFocus}
        onClick={toggleTones}
        style={{
          width: '100%',
          minWidth: 0,
          aspectRatio: '1',
          display: 'grid',
          placeItems: 'center',
          position: 'relative',
          border: `1px solid ${chosenTone ? tokens.primary : 'transparent'}`,
          borderRadius: 11,
          background: chosenTone ? tokens.surfaceSubtle : tokens.surfaceRaised,
          cursor: 'pointer',
          fontSize: 24,
        }}
      >
        {chosenTone?.native ?? emoji.native}
        {hasTones && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: 3,
              bottom: 1,
              fontSize: 9,
              color: tokens.foregroundMuted,
            }}
          >
            ●
          </span>
        )}
      </button>
      {tonesOpen &&
        tonePosition &&
        createPortal(
          <div
            ref={tonePanelRef}
            role="dialog"
            aria-label={`${emoji.name} skin tone`}
            tabIndex={-1}
            style={{
              position: 'fixed',
              zIndex: 10000,
              top: tonePosition.top,
              left: tonePosition.left,
              display: 'flex',
              gap: 3,
              padding: 5,
              border: `1px solid ${tokens.borderSubtle}`,
              borderRadius: 12,
              background: tokens.popover,
              boxShadow: '0 10px 28px #0006', // theme-exempt: shadows stay black in both themes
            }}
          >
            {emoji.toneOptions.map((tone) => {
              const isSelectedTone = selectedValue === tone.native;
              return (
                <button
                  key={tone.id}
                  ref={(node) => {
                    if (isSelectedTone) {
                      selectedToneRef.current = node;
                    } else if (selectedToneRef.current === node) {
                      selectedToneRef.current = null;
                    }
                  }}
                  type="button"
                  aria-label={tone.toneLabel}
                  aria-pressed={isSelectedTone}
                  title={tone.toneLabel}
                  onClick={() => chooseTone(tone.native)}
                  style={{
                    width: 30,
                    height: 30,
                    flex: '0 0 30px',
                    border: `1px solid ${isSelectedTone ? tokens.primary : tokens.borderSubtle}`,
                    borderRadius: 8,
                    background: isSelectedTone ? tokens.surfaceSubtle : 'transparent',
                    cursor: 'pointer',
                    fontSize: 18,
                    padding: 0,
                  }}
                >
                  {tone.native}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function EntityIconPicker({
  mode,
  value,
  onChange,
  compact = false,
  allowClear = false,
  label,
}: EntityIconPickerProps) {
  const { tokens } = useTheme();
  const pickerId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<PickerKind>(
    mode === 'emoji' ? 'emoji' : mode === 'phosphor' ? 'phosphor' : 'lucide',
  );
  const [activeCategory, setActiveCategory] = useState('recent');
  const [activeIconPurpose, setActiveIconPurpose] = useState<IconPurpose>('finance');
  const [visibleIconCount, setVisibleIconCount] = useState(120);
  const triggerLabel = label ?? (value ? 'Change icon' : 'Choose icon');
  const matchingEmojis = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const recent = getRecentEmojiOptions();
    const options = needle
      ? allEmojiPickerOptions
      : activeCategory === 'recent'
        ? recent.length
          ? recent
          : getPopularEmojiOptions()
        : activeCategory === 'popular'
          ? getPopularEmojiOptions()
          : activeCategory === 'all'
            ? allEmojiPickerOptions
            : getEmojiPickerOptions(activeCategory);
    return needle
      ? options.filter(
          (emoji) => emoji.searchText.includes(needle) || emoji.native.includes(needle),
        )
      : options;
  }, [activeCategory, search]);
  const matchingIcons = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return lucideIcons.filter((icon) =>
      needle
        ? icon.searchText.includes(needle)
        : activeIconPurpose === 'all' || icon.purpose === activeIconPurpose,
    );
  }, [activeIconPurpose, search]);
  const matchingPhosphorIcons = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return phosphorIcons.filter((icon) =>
      needle
        ? icon.searchText.includes(needle)
        : activeIconPurpose === 'all' || icon.purpose === activeIconPurpose,
    );
  }, [activeIconPurpose, search]);
  const displayedIcons = matchingIcons.slice(0, visibleIconCount);
  const displayedPhosphorIcons = matchingPhosphorIcons.slice(0, visibleIconCount);
  const hasKindTabs = mode === 'either' || mode === 'all';
  const kindChoices: readonly PickerKind[] =
    mode === 'all' ? ['emoji', 'lucide', 'phosphor'] : ['emoji', 'lucide'];

  function openPicker() {
    if (mode === 'either' || mode === 'all') {
      setKind(
        value?.startsWith('phosphor:')
          ? 'phosphor'
          : value?.startsWith('lucide:')
            ? 'lucide'
            : 'emoji',
      );
    } else setKind(mode);
    setActiveCategory(getRecentEmojiOptions().length ? 'recent' : 'popular');
    setActiveIconPurpose('finance');
    setVisibleIconCount(120);
    setOpen(true);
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
    setVisibleIconCount(120);
    setActiveCategory(getRecentEmojiOptions().length ? 'recent' : 'popular');
    setActiveIconPurpose('finance');
  }

  const kindTabs = useRovingFocus<HTMLButtonElement>({
    count: kindChoices.length,
    activeIndex: kindChoices.indexOf(kind),
    orientation: 'horizontal',
    onActiveIndexChange: (index) => {
      const nextKind = kindChoices[index];
      if (nextKind) changeKind(nextKind);
    },
  });

  const purposeTabs = useRovingFocus<HTMLButtonElement>({
    count: iconPurposeCategories.length,
    activeIndex: iconPurposeCategories.findIndex((category) => category.id === activeIconPurpose),
    orientation: 'horizontal',
    onActiveIndexChange: (index) => {
      const category = iconPurposeCategories[index];
      if (!category) return;
      setActiveIconPurpose(category.id);
      setSearch('');
      setVisibleIconCount(120);
    },
  });

  const emojiCategoryTabs = useRovingFocus<HTMLButtonElement>({
    count: emojiTabs.length,
    activeIndex: emojiTabs.findIndex((category) => category.id === activeCategory),
    orientation: 'horizontal',
    onActiveIndexChange: (index) => {
      const category = emojiTabs[index];
      if (!category) return;
      setActiveCategory(category.id);
      setSearch('');
    },
  });

  const emojiGrid = useGridNavigation({
    items: matchingEmojis,
    minItemWidth: 42,
    gap: 6,
    defaultColumns: 6,
    selectedIndex: matchingEmojis.findIndex((emoji) =>
      emoji.toneOptions.some((tone) => tone.native === value),
    ),
  });

  const lucideGrid = useGridNavigation({
    items: displayedIcons,
    minItemWidth: 42,
    gap: 6,
    defaultColumns: 6,
    selectedIndex: displayedIcons.findIndex((icon) => value === `lucide:${icon.name}`),
  });

  const phosphorGrid = useGridNavigation({
    items: displayedPhosphorIcons,
    minItemWidth: 42,
    gap: 6,
    defaultColumns: 6,
    selectedIndex: displayedPhosphorIcons.findIndex((icon) => value === `phosphor:${icon.name}`),
  });

  const activeKindPanel = (
    <>
      <Input
        accessibilityLabel={kind === 'emoji' ? 'Search emoji' : `Search ${kind} icons`}
        placeholder={kind === 'emoji' ? 'Search all emoji' : `Search all ${kind} icons`}
        value={search}
        onChangeText={(nextSearch) => {
          setSearch(nextSearch);
          setVisibleIconCount(120);
        }}
        autoCapitalize="none"
        autoCorrect="off"
      />
      {kind !== 'emoji' && (
        <div
          role="tablist"
          aria-label={`${kind} icon purpose`}
          onKeyDown={purposeTabs.onKeyDown}
          style={{ display: 'flex', gap: 5, overflowX: 'auto', paddingBottom: 2 }}
        >
          {iconPurposeCategories.map((category, index) => {
            const itemProps = purposeTabs.getItemProps(index);
            return (
              <button
                key={category.id}
                id={`${pickerId}-purpose-tab-${category.id}`}
                ref={itemProps.ref}
                type="button"
                role="tab"
                aria-selected={activeIconPurpose === category.id}
                aria-controls={`${pickerId}-${kind}-panel`}
                tabIndex={itemProps.tabIndex}
                onClick={() => {
                  setActiveIconPurpose(category.id);
                  setSearch('');
                  setVisibleIconCount(120);
                }}
                style={{
                  minHeight: 34,
                  padding: '0 10px',
                  flex: '0 0 auto',
                  border: 0,
                  borderRadius: 9,
                  background:
                    activeIconPurpose === category.id ? tokens.surfaceSubtle : 'transparent',
                  color:
                    activeIconPurpose === category.id ? tokens.primary : tokens.foregroundMuted,
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {category.label}
              </button>
            );
          })}
        </div>
      )}
      {kind === 'emoji' ? (
        <>
          <div
            role="tablist"
            aria-label="Emoji categories"
            onKeyDown={emojiCategoryTabs.onKeyDown}
            style={{ display: 'flex', gap: 5, overflowX: 'auto', paddingBottom: 2 }}
          >
            {emojiTabs.map((category, index) => {
              const itemProps = emojiCategoryTabs.getItemProps(index);
              return (
                <button
                  key={category.id}
                  id={`${pickerId}-emoji-tab-${category.id}`}
                  ref={itemProps.ref}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === category.id}
                  aria-controls={`${pickerId}-emoji-panel`}
                  tabIndex={itemProps.tabIndex}
                  onClick={() => {
                    setActiveCategory(category.id);
                    setSearch('');
                  }}
                  style={{
                    minHeight: 34,
                    padding: '0 10px',
                    flex: '0 0 auto',
                    border: 0,
                    borderRadius: 9,
                    background:
                      activeCategory === category.id ? tokens.surfaceSubtle : 'transparent',
                    color: activeCategory === category.id ? tokens.primary : tokens.foregroundMuted,
                    cursor: 'pointer',
                    fontSize: 12,
                  }}
                >
                  {category.label}
                </button>
              );
            })}
          </div>
          <div
            id={`${pickerId}-emoji-panel`}
            role="tabpanel"
            aria-labelledby={`${pickerId}-emoji-tab-${activeCategory}`}
            style={{ display: 'grid', gap: '1rem', minWidth: 0 }}
          >
            {emojiGrid.rows.length > 0 ? (
              <div
                ref={emojiGrid.gridRef}
                role="grid"
                aria-label={
                  search
                    ? 'Emoji search results'
                    : `${emojiTabs.find((category) => category.id === activeCategory)?.label ?? 'All'} emoji`
                }
                onKeyDown={emojiGrid.onKeyDown}
                style={{
                  maxHeight: 326,
                  overflowY: 'auto',
                  display: 'grid',
                  gap: 6,
                  padding: '2px 1px',
                }}
              >
                {emojiGrid.rows.map((row) => (
                  <div
                    key={row.rowIndex}
                    role="row"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${emojiGrid.columns}, minmax(0, 1fr))`,
                      gap: 6,
                    }}
                  >
                    {row.cells.map(({ item: emoji, index }) => (
                      <EmojiTile
                        key={emoji.id}
                        emoji={emoji}
                        selectedValue={value}
                        onSelect={select}
                        cellFocus={emojiGrid.getCellFocusProps(index)}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <Typography variant="small">No emoji match that search.</Typography>
            )}
          </div>
        </>
      ) : kind === 'lucide' ? (
        <div
          id={`${pickerId}-lucide-panel`}
          role="tabpanel"
          aria-labelledby={`${pickerId}-purpose-tab-${activeIconPurpose}`}
          style={{ display: 'grid', gap: '1rem', minWidth: 0 }}
        >
          {lucideGrid.rows.length > 0 && (
            <div
              ref={lucideGrid.gridRef}
              role="grid"
              aria-label={
                search
                  ? 'Icon search results'
                  : `${iconPurposeCategories.find((category) => category.id === activeIconPurpose)?.label ?? 'All icons'} catalog`
              }
              onKeyDown={lucideGrid.onKeyDown}
              style={{
                maxHeight: 356,
                overflowY: 'auto',
                display: 'grid',
                gap: 6,
                padding: '2px 1px',
              }}
            >
              {lucideGrid.rows.map((row) => (
                <div
                  key={row.rowIndex}
                  role="row"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${lucideGrid.columns}, minmax(0, 1fr))`,
                    gap: 6,
                  }}
                >
                  {row.cells.map(({ item: icon, index }) => (
                    <IconTile
                      key={icon.name}
                      icon={icon}
                      selected={value === `lucide:${icon.name}`}
                      onSelect={() => select(`lucide:${icon.name}`)}
                      cellFocus={lucideGrid.getCellFocusProps(index)}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
          {matchingIcons.length === 0 ? (
            <Typography variant="small">No Lucide icon matches that search.</Typography>
          ) : matchingIcons.length > displayedIcons.length ? (
            <Button variant="ghost" onPress={() => setVisibleIconCount((count) => count + 120)}>
              Show more icons ({matchingIcons.length - displayedIcons.length} remaining)
            </Button>
          ) : null}
        </div>
      ) : null}
      {kind === 'phosphor' && (
        <div
          id={`${pickerId}-phosphor-panel`}
          role="tabpanel"
          aria-labelledby={`${pickerId}-purpose-tab-${activeIconPurpose}`}
          style={{ display: 'grid', gap: '1rem', minWidth: 0 }}
        >
          {phosphorGrid.rows.length > 0 && (
            <div
              ref={phosphorGrid.gridRef}
              role="grid"
              aria-label={
                search
                  ? 'Phosphor icon search results'
                  : `${iconPurposeCategories.find((category) => category.id === activeIconPurpose)?.label ?? 'All icons'} Phosphor catalog`
              }
              onKeyDown={phosphorGrid.onKeyDown}
              style={{
                maxHeight: 356,
                overflowY: 'auto',
                display: 'grid',
                gap: 6,
                padding: '2px 1px',
              }}
            >
              {phosphorGrid.rows.map((row) => (
                <div
                  key={row.rowIndex}
                  role="row"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${phosphorGrid.columns}, minmax(0, 1fr))`,
                    gap: 6,
                  }}
                >
                  {row.cells.map(({ item: icon, index }) => {
                    const Icon = icon.Icon;
                    const isSelected = value === `phosphor:${icon.name}`;
                    const cellFocus = phosphorGrid.getCellFocusProps(index);
                    return (
                      <div
                        key={icon.name}
                        role="gridcell"
                        aria-selected={isSelected}
                        style={{ minWidth: 0 }}
                      >
                        <button
                          ref={cellFocus.ref}
                          type="button"
                          aria-label={icon.searchText}
                          aria-pressed={isSelected}
                          tabIndex={cellFocus.tabIndex}
                          onFocus={cellFocus.onFocus}
                          onClick={() => select(`phosphor:${icon.name}`)}
                          style={{
                            width: '100%',
                            minWidth: 0,
                            minHeight: 46,
                            aspectRatio: '1',
                            display: 'grid',
                            placeItems: 'center',
                            border: `1px solid ${isSelected ? tokens.primary : tokens.borderSubtle}`,
                            borderRadius: 11,
                            background: isSelected ? tokens.surfaceSubtle : tokens.surfaceRaised,
                            color: tokens.primary,
                            cursor: 'pointer',
                          }}
                        >
                          <Icon size={20} color={tokens.primary} weight="fill" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          {matchingPhosphorIcons.length === 0 ? (
            <Typography variant="small">No Phosphor icon matches that search.</Typography>
          ) : matchingPhosphorIcons.length > displayedPhosphorIcons.length ? (
            <Button variant="ghost" onPress={() => setVisibleIconCount((count) => count + 120)}>
              Show more icons ({matchingPhosphorIcons.length - displayedPhosphorIcons.length}{' '}
              remaining)
            </Button>
          ) : null}
        </div>
      )}
    </>
  );

  return (
    <>
      <Button
        variant={compact ? 'ghost' : 'outline'}
        size={compact ? 'icon' : 'default'}
        accessibilityLabel={triggerLabel}
        onPress={openPicker}
        style={compact ? undefined : { alignSelf: 'flex-start', gap: 10 }}
      >
        {value ? (
          <EntityIcon value={value} size={22} color={tokens.primary} />
        ) : mode === 'phosphor' ? (
          <PhosphorIcons.Plus size={19} color={tokens.primary} weight="fill" aria-hidden="true" />
        ) : (
          <LucideIcons.Plus size={19} color={tokens.primary} aria-hidden="true" />
        )}
        {!compact && (
          <Text>
            {label ??
              (value
                ? mode === 'emoji'
                  ? 'Change emoji'
                  : 'Change icon'
                : mode === 'emoji'
                  ? 'Choose emoji'
                  : 'Choose icon')}
          </Text>
        )}
      </Button>
      <Sheet
        visible={open}
        onClose={() => {
          setOpen(false);
          setSearch('');
        }}
        title={
          mode === 'emoji'
            ? 'Choose an emoji'
            : mode === 'phosphor'
              ? 'Choose a Phosphor icon'
              : mode === 'lucide'
                ? 'Choose a Lucide icon'
                : 'Choose an emoji or icon'
        }
      >
        {hasKindTabs && (
          <div
            role="tablist"
            aria-label="Icon type"
            onKeyDown={kindTabs.onKeyDown}
            style={{ display: 'flex', gap: 6 }}
          >
            {kindChoices.map((choice, index) => {
              const itemProps = kindTabs.getItemProps(index);
              return (
                <button
                  key={choice}
                  id={`${pickerId}-kind-tab-${choice}`}
                  ref={itemProps.ref}
                  type="button"
                  role="tab"
                  aria-selected={kind === choice}
                  aria-controls={`${pickerId}-kind-panel`}
                  tabIndex={itemProps.tabIndex}
                  onClick={() => changeKind(choice)}
                  style={{
                    minHeight: 36,
                    padding: '0 14px',
                    border: `1px solid ${kind === choice ? tokens.primary : tokens.borderSubtle}`,
                    borderRadius: 10,
                    background: kind === choice ? tokens.surfaceSubtle : 'transparent',
                    color: tokens.foreground,
                    cursor: 'pointer',
                  }}
                >
                  {choice === 'emoji'
                    ? 'Emoji'
                    : `${choice[0]!.toUpperCase()}${choice.slice(1)} icons`}
                </button>
              );
            })}
          </div>
        )}
        {hasKindTabs ? (
          <div
            id={`${pickerId}-kind-panel`}
            role="tabpanel"
            aria-labelledby={`${pickerId}-kind-tab-${kind}`}
            style={{ display: 'grid', gap: '1rem', minWidth: 0 }}
          >
            {activeKindPanel}
          </div>
        ) : (
          activeKindPanel
        )}
        {allowClear && value && (
          <Button variant="ghost" onPress={() => select(undefined)}>
            Use automatic icon
          </Button>
        )}
      </Sheet>
    </>
  );
}
