import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RankedBars } from '@finapp/ui/charts';
import { ChatThread } from '@finapp/ui/chat';
import {
  CategoriesOverview,
  GroupCreateScreen,
  NotificationsScreen,
  PeopleHubScreen,
} from '@finapp/ui/finance';
import { HoverCard, ThemeProvider } from '@finapp/ui/web';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function renderWithTheme(element: React.ReactNode) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

function readRepoFile(relativePath: string) {
  return readFileSync(`${REPO_ROOT}${relativePath}`, 'utf8');
}

describe('Native accessible naming (WCAG 2.5.3 Label in Name)', () => {
  it('computes HoverCard fallback button name from text children instead of overriding aria-label', () => {
    const textTrigger = renderWithTheme(
      React.createElement(
        HoverCard,
        {
          label: 'Priya Nair',
          content: React.createElement('span', null, '3 shared groups'),
        },
        '@priya',
      ),
    );
    expect(textTrigger).not.toContain('aria-label="Show additional information"');
    expect(textTrigger).toContain('>@priya</button>');

    const textWithExplicitTriggerLabel = renderWithTheme(
      React.createElement(
        HoverCard,
        {
          label: 'Priya Nair',
          triggerLabel: 'View profile details',
          content: React.createElement('span', null, '3 shared groups'),
        },
        '@priya',
      ),
    );
    expect(textWithExplicitTriggerLabel).not.toContain('aria-label="View profile details"');
    const describedByMatch = textWithExplicitTriggerLabel.match(/aria-describedby="([^"]+)"/);
    expect(describedByMatch).not.toBeNull();
    expect(textWithExplicitTriggerLabel).toContain(
      `<span id="${describedByMatch![1]}" class="finapp-sr-only">View profile details</span>`,
    );

    const iconOnlyDefault = renderWithTheme(
      React.createElement(
        HoverCard,
        {
          label: 'Help',
          content: React.createElement('span', null, 'Details'),
        },
        React.createElement('svg', { 'aria-hidden': 'true' }),
      ),
    );
    expect(iconOnlyDefault).toContain('aria-label="Show additional information"');

    const iconOnlyCustom = renderWithTheme(
      React.createElement(
        HoverCard,
        {
          label: 'Help',
          triggerLabel: 'Account help',
          content: React.createElement('span', null, 'Details'),
        },
        React.createElement('svg', { 'aria-hidden': 'true' }),
      ),
    );
    expect(iconOnlyCustom).toContain('aria-label="Account help"');
  });

  it('omits overriding aria-label on CategoriesOverview rows', () => {
    const html = renderWithTheme(
      React.createElement(CategoriesOverview, {
        items: [
          {
            id: 'cat-1',
            name: 'Food & Dining',
            kind: 'expense',
            currency: 'USD',
            monthSpentMinor: 42000n,
            monthReceivedMinor: 0n,
            recentSpendMinor: 42000n,
            transactionCount: 12,
            monthlyLimitMinor: 60000n,
            limitAlertPercent: 80,
            lastActivityAt: Date.now(),
          },
        ],
        defaultCurrency: 'USD',
        onOpenCategory: () => {},
        onAddCategory: () => {},
        onOpenAnalytics: () => {},
      }),
    );

    expect(html).not.toContain('aria-label="Open Food &amp; Dining category"');
    expect(html).toContain('Food &amp; Dining');
    expect(html).toContain('12 transactions this month');
  });

  it('omits overriding aria-label on RankedBars interactive and static rows', () => {
    const interactiveHtml = renderWithTheme(
      React.createElement(RankedBars, {
        items: [
          { id: 'food', label: 'Food', detail: '4 transactions', value: 120, display: '$120' },
        ],
        onSelect: () => {},
      }),
    );
    expect(interactiveHtml).not.toContain('aria-label="Food: $120"');
    expect(interactiveHtml).toContain('<button type="button"');
    expect(interactiveHtml).toContain('Food');
    expect(interactiveHtml).toContain('4 transactions');
    expect(interactiveHtml).toContain('$120');

    const staticHtml = renderWithTheme(
      React.createElement(RankedBars, {
        items: [{ id: 'rent', label: 'Rent', value: 1000, display: '$1,000' }],
      }),
    );
    expect(staticHtml).not.toContain('aria-label="Rent: $1,000"');
  });

  it('uses native text and sr-only unread badge text in PeopleHubScreen while preserving icon-only analytics labels', () => {
    const html = renderWithTheme(
      React.createElement(PeopleHubScreen, {
        people: [
          {
            id: 'p1',
            displayName: 'Priya Nair',
            username: 'priya',
            unreadCount: 3,
            active: true,
          },
        ],
        groups: [
          {
            id: 'g1',
            name: 'Goa Trip',
            memberCount: 4,
            unreadCount: 2,
          },
        ],
        onOpenPerson: () => {},
        onOpenPersonAnalytics: () => {},
        onOpenGroup: () => {},
        onOpenGroupAnalytics: () => {},
        onOpenPeople: () => {},
        onOpenGroups: () => {},
        onAddFriend: () => {},
        onCreateGroup: () => {},
      }),
    );

    expect(html).not.toContain('aria-label="Priya Nair, 3 new messages"');
    expect(html).not.toContain('aria-label="Goa Trip, 2 new messages"');
    expect(html).toContain('<span class="finapp-sr-only"> new messages</span>');
    expect(html).toContain('aria-label="Priya Nair analytics"');
    expect(html).toContain('aria-label="Goa Trip analytics"');
  });

  it('uses aria-describedby and sr-only details on NotificationsScreen rows while preserving action button labels', () => {
    const html = renderWithTheme(
      React.createElement(NotificationsScreen, {
        items: [
          {
            id: 'n1',
            type: 'group_expense',
            title: 'Dinner split',
            body: 'Priya added $45.00',
            createdAt: Date.now() - 60_000,
          },
        ],
        onOpen: () => {},
        onToggleRead: () => {},
        onDelete: () => {},
        onMarkAllRead: () => {},
      }),
    );

    expect(html).not.toContain('aria-label="Unread.');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('class="finapp-sr-only">Unread.');
    expect(html).toContain('aria-label="Mark “Dinner split” as read"');
    expect(html).toContain('aria-label="Delete “Dinner split”"');
  });

  it('uses native text and sr-only suffixes for pinned messages and reactions in ChatThread', () => {
    const html = renderWithTheme(
      React.createElement(ChatThread, {
        title: 'Goa Trip',
        pinned: [
          {
            id: 'm1',
            senderName: 'Priya',
            text: 'Flight leaves at 6am',
            canUnpin: true,
          },
        ],
        messages: [
          {
            id: 'm1',
            kind: 'text',
            senderName: 'Priya',
            text: 'Flight leaves at 6am',
            createdAt: Date.now(),
            isOwn: false,
            reactions: [
              { emoji: '👍', count: 1 },
              { emoji: '🎉', count: 3 },
            ],
          },
        ],
        onSend: () => {},
        onReact: () => {},
        onTogglePin: () => {},
      }),
    );

    expect(html).not.toContain('aria-label="Pinned message from Priya');
    expect(html).not.toContain('aria-label="👍 reaction');
    expect(html).not.toContain('aria-label="🎉 reaction');
    expect(html).toContain('<span class="finapp-sr-only"> Jump to message</span>');
    expect(html).toContain('<span class="finapp-sr-only"> reaction</span>');
    expect(html).toContain('<span class="finapp-sr-only"> reactions</span>');
  });

  it('uses native text and sr-only remove suffix on GroupCreateScreen search results and chips', () => {
    const html = renderWithTheme(
      React.createElement(GroupCreateScreen, {
        name: 'Weekend',
        onNameChange: () => {},
        icon: 'phosphor:UsersThree',
        onIconChange: () => {},
        color: '#2563eb',
        onColorChange: () => {},
        currency: 'USD',
        onCurrencyChange: () => {},
        currencies: ['USD'],
        description: '',
        onDescriptionChange: () => {},
        category: '',
        onCategoryChange: () => {},
        tags: [],
        onTagsChange: () => {},
        usernameInput: 'pri',
        onUsernameInputChange: () => {},
        query: 'pri',
        suggestions: [
          {
            id: 'u1',
            displayName: 'Priya Nair',
            username: 'priya',
          },
        ],
        usernames: ['alex'],
        onAddUsername: () => {},
        onRemoveUsername: () => {},
        phoneInput: '',
        onPhoneInputChange: () => {},
        phoneVerified: true,
        contactBusy: false,
        phones: ['+15550100'],
        onAddPhone: () => {},
        onRemovePhone: () => {},
        pickerAvailable: false,
        busy: false,
        onSubmit: () => {},
        onBack: () => {},
      }),
    );

    expect(html).not.toContain('aria-label="Add Priya Nair, @priya"');
    expect(html).not.toContain('aria-label="Remove @alex"');
    expect(html).not.toContain('aria-label="Remove +15550100"');
    expect(html).toContain('@alex<span class="finapp-sr-only"> remove</span>');
    expect(html).toContain('+15550100<span class="finapp-sr-only"> remove</span>');
  });

  it('associates visible labels with InputOTP and onboarding country trigger in apps/web routes', () => {
    const verifySource = readRepoFile('apps/web/app/verify/screen.tsx');
    expect(verifySource).toContain('id="verify-code"');
    expect(verifySource).toContain('label="Six-digit code"');
    expect(verifySource).toContain('<InputOTP value={code} onChangeText={setCode} />');

    const forgotSource = readRepoFile('apps/web/app/forgot-password/screen.tsx');
    expect(forgotSource).toContain('id="reset-code"');
    expect(forgotSource).toContain('label="Six-digit code"');
    expect(forgotSource).toContain('<InputOTP value={code} onChangeText={setCode} />');

    const twoFactorSource = readRepoFile('apps/web/app/two-factor/screen.tsx');
    expect(twoFactorSource).toContain(
      "id={method === 'recovery' ? 'two-factor-recovery' : 'two-factor-code'}",
    );
    expect(twoFactorSource).toContain(
      "label={method === 'recovery' ? 'Recovery code' : 'Six-digit code'}",
    );
    expect(twoFactorSource).toContain('<InputOTP value={code} onChangeText={setCode} />');

    const onboardingSource = readRepoFile('apps/web/app/onboarding/screen.tsx');
    expect(onboardingSource).toContain(
      '<Label id="onboarding-country-label">Country and currency</Label>',
    );
    expect(onboardingSource).toContain(
      'aria-labelledby="onboarding-country-label onboarding-country-value"',
    );
    expect(onboardingSource).toContain('<span id="onboarding-country-value">');
    expect(onboardingSource).not.toMatch(
      /className="auth-currency-trigger"[^>]*?aria-label="Choose country and currency"/,
    );
  });
});
