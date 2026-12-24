'use client';

import React from 'react';
import { ArrowDownRight, ArrowUpRight, Check, Download, Plus } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Input,
  StatTile,
  Switch,
  Tabs,
  ToggleGroup,
  useTheme,
} from '@finapp/ui/web';
import { Meter } from '@finapp/ui/charts';
import { Illustration } from '@finapp/ui/illustrations';
import { TransactionRow } from '@finapp/ui/finance';
import type { AccentValue } from '@finapp/ui/tokens';
import {
  ACCENT_PRESETS,
  DEFAULT_CUSTOM_THEME,
  DENSITY_PROFILES,
  densityLayout,
  generateCustomThemeCss,
  generateCustomTokensJson,
  generateThemeProviderSnippet,
  getAccentContrastReport,
  isValidAccent,
  tokensFor,
  type CustomThemeConfig,
} from '@/lib/theme-customizer';
import { formatInr, inr, spendByMonth } from '@/demos/data';
import { CodeBlock } from '@/components/docs/code-block';
import { Section } from '@/components/docs/section';
import { ThemedFrame } from '@/components/docs/themed-frame';
import { usePrefs } from '@/components/shell/prefs';

type ExportTab = 'css' | 'json' | 'react';

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function PreviewSurface() {
  const [on, setOn] = React.useState(true);
  const [tab, setTab] = React.useState('month');
  return (
    <div className="sc-stack" style={{ gap: 'var(--sc-gap)' }}>
      <div className="sc-row" style={{ justifyContent: 'space-between' }}>
        <Tabs
          label="Period"
          value={tab}
          onChange={setTab}
          tabs={[
            { label: 'Week', value: 'week' },
            { label: 'Month', value: 'month' },
          ]}
        />
        <Badge variant="success">Synced</Badge>
      </div>
      <div className="sc-grid">
        <StatTile
          label="Spent"
          value={formatInr(42_180)}
          tone="expense"
          icon={<ArrowDownRight size={20} />}
          series={spendByMonth}
        />
        <StatTile
          label="Income"
          value={formatInr(132_000)}
          tone="income"
          icon={<ArrowUpRight size={20} />}
        />
      </div>
      <Meter label="🍜 Dining" value={8_400} max={10_000} detail="₹8,400 of ₹10,000" />
      <TransactionRow
        title="Blue Tokai"
        category="Coffee"
        categoryIcon="☕"
        account="HDFC Savings"
        amountMinor={inr(420)}
        currency="INR"
        type="expense"
      />
      <Input aria-label="Merchant" placeholder="Merchant" />
      <Switch label="Round-up savings" value={on} onValueChange={setOn} />
      <ToggleGroup
        type="single"
        label="Type"
        defaultValue="expense"
        options={[
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
        ]}
      />
      <Alert variant="warning" title="Dining is at 84%" description="₹1,600 left this month." />
      <div className="sc-row" style={{ justifyContent: 'space-between' }}>
        <Illustration scene="goal" size={130} />
        <div className="sc-row">
          <Button variant="outline">Cancel</Button>
          <Button>
            <Plus size={16} aria-hidden="true" /> Add
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ThemeCustomizer() {
  const site = useTheme();
  const prefs = usePrefs();
  const [config, setConfig] = React.useState<CustomThemeConfig>(DEFAULT_CUSTOM_THEME);
  const [hex, setHex] = React.useState('#9D7BFF');
  const [tab, setTab] = React.useState<ExportTab>('css');
  const [applied, setApplied] = React.useState(false);

  const initialSiteConfigRef = React.useRef<CustomThemeConfig>({
    mode: site.isDark ? 'dark' : 'light',
    accent: isValidAccent(site.accent) ? site.accent : 'volt',
    density: prefs.density,
  });

  // Start from whatever the site currently shows.
  React.useEffect(() => {
    setConfig(initialSiteConfigRef.current);
    // Only on mount: later edits stay local until "Apply to the whole site".
  }, []);

  const update = (patch: Partial<CustomThemeConfig>) => {
    setApplied(false);
    setConfig((current) => ({ ...current, ...patch }));
  };
  const tokens = tokensFor(config);
  const contrast = getAccentContrastReport(config);
  const layout = densityLayout(config.density);
  const exports: Record<ExportTab, { label: string; code: string; file: string; type: string }> = {
    css: {
      label: 'CSS variables',
      code: generateCustomThemeCss(config),
      file: `finapp-theme-${config.mode}.css`,
      type: 'text/css',
    },
    json: {
      label: 'Tokens JSON',
      code: generateCustomTokensJson(config),
      file: `finapp-tokens-${config.mode}.json`,
      type: 'application/json',
    },
    react: {
      label: 'ThemeProvider',
      code: generateThemeProviderSnippet(config),
      file: 'apply-theme.tsx',
      type: 'text/plain',
    },
  };
  const current = exports[tab];

  return (
    <>
      <Section id="controls" title="Customize">
        <div className="sc-grid sc-grid--2">
          <div className="sc-stack">
            <strong>Mode</strong>
            <div className="sc-filter" role="group" aria-label="Mode">
              {(['dark', 'light'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={config.mode === mode}
                  onClick={() => update({ mode })}
                >
                  {mode[0]!.toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>
            <strong>Density</strong>
            <div className="sc-filter" role="group" aria-label="Density">
              {DENSITY_PROFILES.map((profile) => (
                <button
                  key={profile.value}
                  type="button"
                  aria-pressed={config.density === profile.value}
                  onClick={() => update({ density: profile.value })}
                >
                  {profile.label} ×{profile.scale}
                </button>
              ))}
            </div>
          </div>
          <div className="sc-stack">
            <strong>Accent</strong>
            <div className="sc-filter" role="group" aria-label="Accent">
              {ACCENT_PRESETS.map((preset) => {
                const color = tokensFor({ ...config, accent: preset.value }).primary;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={config.accent === preset.value}
                    onClick={() => update({ accent: preset.value })}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        display: 'inline-block',
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        marginRight: 6,
                        background: color,
                      }}
                    />
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className="sc-row">
              <input
                type="color"
                aria-label="Custom accent colour"
                value={/^#[\da-f]{6}$/i.test(hex) ? hex : '#9d7bff'}
                onChange={(event) => {
                  setHex(event.target.value.toUpperCase());
                  update({ accent: event.target.value.toUpperCase() as `#${string}` });
                }}
              />
              <input
                className="sc-input"
                style={{ maxWidth: 140 }}
                aria-label="Custom accent hex"
                value={hex}
                onChange={(event) => {
                  const value = event.target.value.trim();
                  setHex(value);
                  if (isValidAccent(value)) update({ accent: value as `#${string}` });
                }}
              />
              <span className="sc-subtle">#RRGGBB</span>
            </div>
            <p className="sc-subtle" style={{ margin: 0 }}>
              Light mode darkens bright custom accents so text on them stays readable, exactly as
              createTokens does in the app.
            </p>
          </div>
        </div>
        <div className="sc-row">
          <Button
            onPress={() => {
              site.setAppearance(config.mode);
              site.setAccent(config.accent as AccentValue);
              prefs.setDensity(config.density);
              setApplied(true);
            }}
          >
            {applied ? <Check size={16} aria-hidden="true" /> : null} Apply to the whole site
          </Button>
          <Button
            variant="ghost"
            onPress={() => {
              setHex('#9D7BFF');
              update(DEFAULT_CUSTOM_THEME);
            }}
          >
            Reset
          </Button>
        </div>
      </Section>

      <Section
        id="preview"
        title="Live preview"
        description="Real components inside a ThemeProvider pinned to this mode and accent."
      >
        <ThemedFrame mode={config.mode} accent={config.accent as AccentValue}>
          <div
            className="sc-app"
            data-density={config.density}
            style={{
              padding: 'var(--sc-pad)',
              borderRadius: 24,
              border: '1px solid var(--finapp-border)',
              background: 'var(--finapp-background)',
            }}
          >
            <PreviewSurface />
          </div>
        </ThemedFrame>
      </Section>

      <Section id="contrast" title="Contrast check">
        <div className="sc-grid">
          <div className="sc-stat">
            <strong>{contrast.onBackground}:1</strong>
            <span>
              Accent on background{' '}
              {contrast.meetsUiContrast ? '· passes 3:1 for UI' : '· below 3:1'}
            </span>
          </div>
          <div className="sc-stat">
            <strong>{contrast.foregroundOnPrimary}:1</strong>
            <span>
              Label on accent{' '}
              {contrast.meetsTextContrast ? '· passes 4.5:1 for text' : '· below 4.5:1'}
            </span>
          </div>
          <div className="sc-stat">
            <strong style={{ fontSize: 20 }}>{contrast.primary}</strong>
            <span>Resolved primary · label {contrast.primaryForeground}</span>
          </div>
        </div>
      </Section>

      <Section id="tokens" title="Tokens">
        <div
          className="sc-grid"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}
        >
          {Object.entries(tokens)
            .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
            .map(([name, value]) => (
              <div key={name} className="sc-swatch">
                <span
                  className="sc-swatch__chip"
                  style={{
                    background: tokens.background,
                    boxShadow: `inset 0 0 0 100px ${value}`,
                  }}
                />
                <strong>{name}</strong>
                <code>{value}</code>
              </div>
            ))}
        </div>
        <div className="sc-table-wrap" role="region" aria-label="Layout tokens" tabIndex={0}>
          <table className="sc-table">
            <thead>
              <tr>
                <th scope="col">Layout token</th>
                <th scope="col">Value ({config.density})</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(layout).map(([name, value]) => (
                <tr key={name}>
                  <td>
                    <code>{name}</code>
                  </td>
                  <td>{value}px</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="export" title="Export">
        <div className="sc-row" style={{ justifyContent: 'space-between' }}>
          <div className="sc-tabs" role="tablist" aria-label="Export format">
            {(Object.keys(exports) as ExportTab[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
              >
                {exports[key].label}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            onPress={() => download(current.file, current.code, current.type)}
          >
            <Download size={14} aria-hidden="true" /> Download {current.file}
          </Button>
        </div>
        <CodeBlock code={current.code} label={current.file} highlight={tab === 'react'} />
      </Section>
    </>
  );
}
