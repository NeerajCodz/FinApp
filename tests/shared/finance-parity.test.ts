import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const financeDir = new URL('../../packages/ui/src/finance/', import.meta.url);
const readFinance = (path: string) => readFileSync(new URL(path, financeDir), 'utf8');
const platforms = ['web', 'native'] as const;

const NATIVE_ONLY_EXPORTS = new Set([
  'AmountKeypad',
  'BalanceRow',
  'GroupChatPreview',
  'InsightCard',
  'PeriodSelector',
  'PickerSheet',
  'RecurringBadge',
  'SettingsChips',
  'SettingsScreen',
  'SettlementRow',
  'SocialPersonRow',
  'SplitMemberRow',
  'TransactionCards',
  'useSettingsToneColor',
]);

const WEB_ONLY_EXPORTS = new Set([
  'CHROME_BOTTOM_SELECTOR',
  'CHROME_SCROLL_SAFETY_MARGIN_PX',
  'CHROME_TOP_SELECTOR',
  'ChromeElementMeasurement',
  'ChromeRegion',
  'CountUp',
  'FinanceWorkspace',
  'LockPinInput',
  'MobileFinanceNav',
  'SettingsField',
  'SettingsShell',
  'SocialPersonCard',
  'TransactionTable',
  'computeChromeScrollOffsets',
  'settleStyles',
  'useChromeScrollPadding',
]);

function parseNamedExports(source: string): Set<string> {
  const names = new Set<string>();
  for (const match of source.matchAll(
    /export\s+(?:type\s+)?\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"]/g,
  )) {
    for (const part of match[1]!.split(',')) {
      const cleaned = part.trim().replace(/^type\s+/, '');
      if (!cleaned) continue;
      const alias = /\bas\s+(\w+)$/.exec(cleaned);
      names.add(alias ? alias[1]! : cleaned);
    }
  }
  return names;
}

function parentReExportSpecifiers(source: string): string[] {
  return [...source.matchAll(/export\s+[\s\S]*?\s+from\s*['"](\.\.[^'"]+)['"]/g)].map(
    (match) => match[1]!,
  );
}

describe('finance barrel web/native parity', () => {
  it('re-exports sharedExports.ts from both platform barrels with zero other parent re-exports', () => {
    for (const platform of platforms) {
      const source = readFinance(`${platform}/index.ts`);
      expect(source).toContain("export * from '../sharedExports';");
      expect(parentReExportSpecifiers(source)).toEqual(['../sharedExports']);
    }
  });

  it('keeps native and web barrel exports aligned except for intentional platform-only exports', () => {
    const nativeExports = parseNamedExports(readFinance('native/index.ts'));
    const webExports = parseNamedExports(readFinance('web/index.ts'));

    const unexpectedNativeOnly = [...nativeExports]
      .filter((name) => !webExports.has(name) && !NATIVE_ONLY_EXPORTS.has(name))
      .sort();
    const unexpectedWebOnly = [...webExports]
      .filter((name) => !nativeExports.has(name) && !WEB_ONLY_EXPORTS.has(name))
      .sort();
    const staleNativeAllowlist = [...NATIVE_ONLY_EXPORTS]
      .filter((name) => !nativeExports.has(name) || webExports.has(name))
      .sort();
    const staleWebAllowlist = [...WEB_ONLY_EXPORTS]
      .filter((name) => !webExports.has(name) || nativeExports.has(name))
      .sort();

    expect(unexpectedNativeOnly).toEqual([]);
    expect(unexpectedWebOnly).toEqual([]);
    expect(staleNativeAllowlist).toEqual([]);
    expect(staleWebAllowlist).toEqual([]);
  });

  it('delegates paired component logic to shared finance modules on both platforms', () => {
    for (const platform of platforms) {
      const iconPicker = readFinance(`${platform}/EntityIconPicker.tsx`);
      expect(iconPicker).toContain("from '../useEntityIconPickerViewModel'");
      expect(iconPicker).not.toContain('function componentFor(');

      const groupChat = readFinance(`${platform}/GroupChatScreen.tsx`);
      expect(groupChat).toContain("from '../groupChat'");
      expect(groupChat).not.toContain('function threadMessages(');
      expect(groupChat).not.toContain('export function groupChatMessages(');

      const goalAnalytics = readFinance(`${platform}/GoalAnalyticsPanel.tsx`);
      expect(goalAnalytics).toContain('deriveGoalAnalyticsPanelViewModel');
      expect(goalAnalytics).not.toContain('Manual / unavailable account');

      const categoriesOverview = readFinance(`${platform}/CategoriesOverview.tsx`);
      expect(categoriesOverview).toContain("from '../useCategoriesOverviewViewModel'");
      expect(categoriesOverview).not.toContain('function dateLabel(');

      const categoryDetail = readFinance(`${platform}/CategoryDetailScreen.tsx`);
      expect(categoryDetail).toContain("from '../useCategoryDetailViewModel'");
      expect(categoryDetail).not.toContain('function dateRange(');
      expect(categoryDetail).not.toContain('function amountTotal(');

      const categoryAnalytics = readFinance(`${platform}/CategoryAnalyticsScreen.tsx`);
      expect(categoryAnalytics).toContain("from '../useCategoryAnalyticsViewModel'");
      expect(categoryAnalytics).not.toContain('function periodRange(');
      expect(categoryAnalytics).not.toContain('function categoryColor(');

      const groupDetail = readFinance(`${platform}/GroupDetailScreen.tsx`);
      expect(groupDetail).toContain("from '../useGroupDetailViewModel'");
      expect(groupDetail).not.toContain('simplifyDebts(');

      const goalEditor = readFinance(`${platform}/GoalEditor.tsx`);
      expect(goalEditor).toContain("from '../useGoalEditorViewModel'");
      expect(goalEditor).not.toContain('../web/GoalEditor');
      expect(goalEditor).not.toContain('buildGoalAnalyticsModel(');

      const groupEdit = readFinance(`${platform}/GroupEditScreen.tsx`);
      expect(groupEdit).toContain("from '../useGroupEditViewModel'");
      expect(groupEdit).not.toContain('const RETENTION_OPTIONS');

      const groupExpenseForm = readFinance(`${platform}/GroupExpenseFormScreen.tsx`);
      expect(groupExpenseForm).toContain("from '../useGroupExpenseFormViewModel'");
    }
  });

  it('keeps platform-specific UI and icon packages out of shared finance modules', () => {
    const forbiddenImports = [
      'react-native',
      'lucide-react-native',
      'phosphor-react-native',
      'react-dom',
      'lucide-react',
      '@phosphor-icons/react',
    ];
    const sharedFiles = readdirSync(financeDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => entry.name);

    for (const file of sharedFiles) {
      const source = readFinance(file);
      for (const pkg of forbiddenImports) {
        expect(source, `${file} must not import ${pkg}`).not.toMatch(
          new RegExp(`from\\s*['"]${pkg.replace('/', '\\/')}['"]`),
        );
      }
    }
  });
});
