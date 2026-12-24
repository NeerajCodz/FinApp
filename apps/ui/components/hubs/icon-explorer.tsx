'use client';

import React from 'react';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bot,
  Calendar,
  CalendarClock,
  CalendarDays,
  Camera,
  Car,
  ChartColumn,
  ChartNoAxesCombined,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Cloud,
  CloudAlert,
  CloudOff,
  Coffee,
  Coins,
  ContactRound,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Fingerprint,
  Flag,
  Heart,
  History,
  House,
  ImageUp,
  Info,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lightbulb,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MessageCircle,
  MoreHorizontal,
  NotebookPen,
  Palette,
  Pencil,
  Phone,
  PieChart,
  PiggyBank,
  Pipette,
  PlugZap,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tag,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Trophy,
  User,
  UserCircle,
  UserPlus,
  UsersRound,
  Utensils,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { categoryEmojiOptions } from '@finapp/ui/category-emoji';
import { LiveRegion } from '@finapp/ui/web';
import {
  FINAPP_ICONS,
  ICON_WEIGHTS,
  iconImportSnippet,
  searchIcons,
  strokeForWeight,
  type FinappIcon,
  type IconWeight,
} from '@/lib/icons';
import { CodeBlock } from '@/components/docs/code-block';
import { Section } from '@/components/docs/section';

/** Lucide glyphs behind the FinApp icon set (same names in lucide-react and lucide-react-native). */
const GLYPHS: Record<string, LucideIcon> = {
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Car,
  ChevronRight,
  ChartColumn,
  ChartNoAxesCombined,
  MessageCircle,
  Check,
  History,
  Coins,
  ContactRound,
  CircleDollarSign,
  Eye,
  EyeOff,
  Filter,
  Settings,
  Heart,
  House,
  Info,
  Landmark,
  LoaderCircle,
  KeyRound,
  Search,
  MoreHorizontal,
  NotebookPen,
  Palette,
  Phone,
  Plus,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  Target,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  User,
  UserCircle,
  UsersRound,
  Utensils,
  Wallet,
  X,
};

/** lucide-react icons imported by the web app and the shared web screens. */
const WEB_ICONS: Record<string, LucideIcon> = {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bot,
  Calendar,
  CalendarClock,
  CalendarDays,
  Camera,
  Car,
  ChartNoAxesCombined,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Cloud,
  CloudAlert,
  CloudOff,
  Coffee,
  Coins,
  ContactRound,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Fingerprint,
  Flag,
  History,
  ImageUp,
  Info,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lightbulb,
  LockKeyhole,
  Mail,
  MessageCircle,
  NotebookPen,
  Palette,
  Pencil,
  PieChart,
  PiggyBank,
  Pipette,
  PlugZap,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tag,
  Target,
  Trash2,
  TrendingUp,
  TriangleAlert,
  Trophy,
  UserPlus,
  UsersRound,
  Utensils,
  Wallet,
  X,
};

const COLORS = [
  ['foreground', 'var(--finapp-foreground)'],
  ['primary', 'var(--finapp-primary)'],
  ['income', 'var(--finapp-income)'],
  ['expense', 'var(--finapp-expense)'],
  ['split', 'var(--finapp-split)'],
] as const;

export function IconExplorer() {
  const [query, setQuery] = React.useState('');
  const [weight, setWeight] = React.useState<IconWeight>('regular');
  const [size, setSize] = React.useState(28);
  const [color, setColor] = React.useState<(typeof COLORS)[number][0]>('foreground');
  const [selected, setSelected] = React.useState<FinappIcon>(FINAPP_ICONS[0]!);
  const [emojiQuery, setEmojiQuery] = React.useState('');

  // Deep links from search: /icons?icon=Wallet
  React.useEffect(() => {
    const name = new URLSearchParams(window.location.search).get('icon');
    const match = FINAPP_ICONS.find((icon) => icon.name === name);
    if (match) {
      setSelected(match);
      document.getElementById('icon-inspector')?.scrollIntoView({ block: 'start' });
    }
  }, []);

  const stroke = strokeForWeight(weight);
  const colorValue = COLORS.find(([name]) => name === color)![1];
  const icons = searchIcons(query);
  const q = query.trim().toLowerCase();
  const webIcons = Object.entries(WEB_ICONS).filter(
    ([name]) => !q || name.toLowerCase().includes(q),
  );
  const emojiQ = emojiQuery.trim().toLowerCase();
  const emoji = categoryEmojiOptions
    .filter(([, text]) => !emojiQ || text.toLowerCase().includes(emojiQ))
    .slice(0, 240);
  const SelectedGlyph = GLYPHS[selected.lucide];

  return (
    <>
      <Section id="icon-controls" title="Controls">
        <div className="sc-grid">
          <label className="sc-control">
            <span>Search</span>
            <input
              className="sc-input"
              placeholder="wallet, split, goal…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="sc-control">
            <span>
              Size <output>{size}px</output>
            </span>
            <input
              type="range"
              min={16}
              max={48}
              step={2}
              value={size}
              onChange={(event) => setSize(Number(event.target.value))}
            />
          </label>
        </div>
        <div className="sc-row">
          <div className="sc-filter" role="group" aria-label="Weight">
            {ICON_WEIGHTS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={weight === value}
                onClick={() => setWeight(value)}
              >
                {value} ({strokeForWeight(value)})
              </button>
            ))}
          </div>
          <div className="sc-filter" role="group" aria-label="Colour token">
            {COLORS.map(([name]) => (
              <button
                key={name}
                type="button"
                aria-pressed={color === name}
                onClick={() => setColor(name)}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section
        id="finapp-icons"
        title="FinApp icon set"
        description={`${FINAPP_ICONS.length} icons in @finapp/ui/icons/native: Lucide glyphs under FinApp names with a weight prop. The web uses the same glyphs from lucide-react.`}
      >
        <div className="sc-icon-grid">
          {icons.map((icon) => {
            const Glyph = GLYPHS[icon.lucide];
            return (
              <button
                key={icon.name}
                type="button"
                className="sc-icon-cell"
                aria-pressed={selected.name === icon.name}
                onClick={() => setSelected(icon)}
                title={`${icon.name} (${icon.lucide})`}
              >
                {Glyph ? (
                  <Glyph size={size} strokeWidth={stroke} color={colorValue} aria-hidden="true" />
                ) : null}
                <span>{icon.name}</span>
              </button>
            );
          })}
        </div>
        {icons.length === 0 ? <p className="sc-muted">No icons match “{query}”.</p> : null}
        <LiveRegion visuallyHidden debounceMs={300}>
          {query.trim()
            ? icons.length === 0
              ? `No icons match “${query}”.`
              : `${icons.length} ${icons.length === 1 ? 'icon' : 'icons'} matching “${query}”.`
            : ''}
        </LiveRegion>
      </Section>

      <Section id="icon-inspector" title={`Inspector: ${selected.name}`}>
        <div className="sc-grid sc-grid--2">
          <div className="sc-panel sc-stack" style={{ justifyItems: 'center' }}>
            {SelectedGlyph ? (
              <SelectedGlyph size={96} strokeWidth={stroke} color={colorValue} aria-hidden="true" />
            ) : null}
            <div className="sc-row" style={{ gap: 6 }}>
              <code className="sc-inline-code">{selected.name}</code>
              <span className="sc-subtle">→ Lucide {selected.lucide}</span>
            </div>
            <div className="sc-row" style={{ gap: 6 }}>
              {selected.tags.map((tag) => (
                <span key={tag} className="sc-chip">
                  {tag}
                </span>
              ))}
            </div>
          </div>
          <div className="sc-stack">
            <CodeBlock label="React Native" code={iconImportSnippet(selected, 'native', weight)} />
            <CodeBlock label="Web" code={iconImportSnippet(selected, 'web', weight)} />
          </div>
        </div>
      </Section>

      <Section
        id="web-icons"
        title="Web icons in use"
        description="lucide-react icons imported across apps/web and the shared web screens."
      >
        <div className="sc-icon-grid">
          {webIcons.map(([name, Glyph]) => (
            <div key={name} className="sc-icon-cell" title={name}>
              <Glyph size={size} strokeWidth={stroke} color={colorValue} aria-hidden="true" />
              <span>{name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section
        id="category-emoji"
        title="Category emoji"
        description={`Categories use emoji as icons; the picker offers ${categoryEmojiOptions.length} (from @finapp/ui/category-emoji).`}
      >
        <input
          className="sc-input"
          aria-label="Search category emoji"
          placeholder="Search emoji, e.g. food, travel, money"
          value={emojiQuery}
          onChange={(event) => setEmojiQuery(event.target.value)}
        />
        <div className="sc-emoji-grid">
          {emoji.map(([native, text]) => (
            <span key={native} title={text} role="img" aria-label={text.split(' ')[0]}>
              {native}
            </span>
          ))}
        </div>
        {(() => {
          const totalEmojiMatches = categoryEmojiOptions.filter(
            ([, text]) => !emojiQ || text.toLowerCase().includes(emojiQ),
          ).length;
          const emojiStatus = emojiQ
            ? totalEmojiMatches === 0
              ? `No emoji match “${emojiQuery}”.`
              : `Showing ${emoji.length} of ${totalEmojiMatches} emoji.`
            : '';
          return (
            <>
              <p className="sc-subtle" style={{ margin: 0 }}>
                Showing {emoji.length} of {totalEmojiMatches}.
              </p>
              <LiveRegion visuallyHidden debounceMs={300}>
                {emojiStatus}
              </LiveRegion>
            </>
          );
        })()}
      </Section>
    </>
  );
}
