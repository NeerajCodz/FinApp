import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  Field,
  FormMessage,
  Input,
  InputOTP,
  Label,
  PasswordField,
  SearchField,
  Textarea,
  ThemeProvider,
} from '../../packages/ui/src/web/index';
import { AmountRow, FieldChip, InlineError } from '../../packages/ui/src/finance/web/QuickForm';
import { GroupExpenseFormScreen } from '../../packages/ui/src/finance/web/GroupExpenseFormScreen';
import * as groupExpenseVm from '../../packages/ui/src/finance/useGroupExpenseFormViewModel';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) =>
    React.createElement('a', { href, ...props }, children),
}));

vi.mock('@convex-dev/auth/react', () => ({
  useAuthActions: () => ({ signIn: vi.fn() }),
}));

vi.mock('convex/react', () => ({
  useQuery: () => undefined,
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
}));

vi.mock('@finapp/ui/finance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@finapp/ui/finance')>();
  return {
    ...actual,
    FinappLogo: () => React.createElement('span', { 'aria-hidden': true }),
  };
});

import VerifyPage from '@/app/verify/page';
import ForgotPasswordPage from '@/app/forgot-password/page';
import TwoFactorPage from '@/app/two-factor/page';

import { ScopePicker } from '@/app/(finance)/settings/developer/shared';
import { TokensSection } from '@/app/(finance)/settings/developer/TokensSection';
import { WebhooksSection } from '@/app/(finance)/settings/developer/WebhooksSection';
import { AppsSection } from '@/app/(finance)/settings/developer/AppsSection';

describe('Field and FormMessage primitives', () => {
  it('wires id, aria-describedby, and aria-invalid to Input and merges caller aria-describedby', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Field,
        {
          id: 'email',
          helperText: 'We will send a code.',
          error: 'Enter a valid email.',
        },
        React.createElement(Label, null, 'Email address'),
        React.createElement(Input, { 'aria-describedby': 'extra-note' }),
      ),
    );

    expect(html).toContain('<label for="email" class="finapp-label">Email address</label>');
    expect(html).toContain('id="email"');
    expect(html).toContain('aria-describedby="email-description email-error extra-note"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('class="finapp-input is-error"');
    expect(html).toContain('id="email-description"');
    expect(html).toContain('id="email-error"');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-live="polite"');
  });

  it('wires PasswordField, Textarea, and InputOTP to Field context', () => {
    const passwordHtml = renderToStaticMarkup(
      React.createElement(
        Field,
        {
          id: 'new-password',
          helperText: 'Use at least eight characters.',
          invalid: true,
          describedBy: 'form-err',
        },
        React.createElement(Label, null, 'New password'),
        React.createElement(PasswordField, { value: '', onChangeText: () => {} }),
      ),
    );
    expect(passwordHtml).toContain('id="new-password"');
    expect(passwordHtml).toContain('aria-controls="new-password"');
    expect(passwordHtml).toContain('aria-describedby="new-password-description form-err"');
    expect(passwordHtml).toContain('aria-invalid="true"');

    const textareaHtml = renderToStaticMarkup(
      React.createElement(
        Field,
        { id: 'bio', error: 'Too long.' },
        React.createElement(Label, null, 'Bio'),
        React.createElement(Textarea, { 'aria-describedby': 'char-count' }),
      ),
    );
    expect(textareaHtml).toContain('<textarea');
    expect(textareaHtml).toContain('id="bio"');
    expect(textareaHtml).toContain('aria-describedby="bio-error char-count"');
    expect(textareaHtml).toContain('aria-invalid="true"');
    expect(textareaHtml).toContain('is-error');

    const otpHtml = renderToStaticMarkup(
      React.createElement(
        Field,
        { id: 'otp-code', error: 'Invalid code.' },
        React.createElement(Label, null, 'Six-digit code'),
        React.createElement(InputOTP, { value: '12', onChangeText: () => {} }),
      ),
    );
    expect(otpHtml).toContain('<label for="otp-code" class="finapp-label">Six-digit code</label>');
    expect(otpHtml).toContain('class="finapp-otp is-error"');
    expect(otpHtml).toContain('id="otp-code"');
    expect(otpHtml).toContain('aria-describedby="otp-code-error"');
    expect(otpHtml).toContain('aria-invalid="true"');
    // Should not override the <Label> with a fallback aria-label
    expect(otpHtml).not.toContain('aria-label="One-time password"');
  });

  it('keeps Input, Textarea, PasswordField, and InputOTP backward compatible outside Field', () => {
    const inputHtml = renderToStaticMarkup(React.createElement(Input, { id: 'plain' }));
    expect(inputHtml).toContain('id="plain"');
    expect(inputHtml).not.toContain('aria-invalid');
    expect(inputHtml).not.toContain('aria-describedby');

    const otpHtml = renderToStaticMarkup(
      React.createElement(InputOTP, { value: '123', onChangeText: () => {} }),
    );
    expect(otpHtml).toContain('aria-label="One-time password"');
    expect(otpHtml).not.toContain('is-error');
    expect(otpHtml).not.toContain('aria-invalid');

    const customOtpHtml = renderToStaticMarkup(
      React.createElement(InputOTP, {
        value: '123',
        onChangeText: () => {},
        id: 'custom-otp',
        error: true,
        'aria-labelledby': 'otp-heading',
        'aria-describedby': 'otp-help',
      }),
    );
    expect(customOtpHtml).toContain('id="custom-otp"');
    expect(customOtpHtml).toContain('aria-labelledby="otp-heading"');
    expect(customOtpHtml).toContain('aria-describedby="otp-help"');
    expect(customOtpHtml).toContain('aria-invalid="true"');
    expect(customOtpHtml).toContain('class="finapp-otp is-error"');
  });

  it('renders FormMessage with role="alert" for errors, role="status" for status, and stays mounted when empty', () => {
    const errorHtml = renderToStaticMarkup(
      React.createElement(FormMessage, { variant: 'error' }, 'Something failed.'),
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).not.toContain('aria-live="polite"');
    expect(errorHtml).toContain('Something failed.');

    const statusHtml = renderToStaticMarkup(
      React.createElement(FormMessage, { variant: 'status' }, 'Saved.'),
    );
    expect(statusHtml).toContain('role="status"');
    expect(statusHtml).toContain('Saved.');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(FormMessage, { variant: 'error' }, ''),
    );
    expect(emptyHtml).toMatch(/<p[^>]*role="alert"[^>]*><\/p>/);
  });

  it('wires SearchField to Field context and preserves standalone compatibility', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Field,
        {
          id: 'search-items',
          label: 'Search',
          helperText: 'Filter items',
          error: 'No match',
        },
        React.createElement(SearchField, {
          value: 'coffee',
          onChangeText: () => {},
          'aria-describedby': 'extra-hint',
        }),
      ),
    );

    expect(html).toContain('<label for="search-items" class="finapp-label">Search</label>');
    expect(html).toContain('class="finapp-search-field is-error"');
    expect(html).toContain('data-error="true"');
    expect(html).toContain('id="search-items"');
    expect(html).toContain('type="search"');
    expect(html).toContain(
      'aria-describedby="search-items-description search-items-error extra-hint"',
    );
    expect(html).toContain('aria-invalid="true"');

    const standaloneHtml = renderToStaticMarkup(
      React.createElement(SearchField, { value: '', onChangeText: () => {}, id: 'plain-search' }),
    );
    expect(standaloneHtml).toContain('id="plain-search"');
    expect(standaloneHtml).not.toContain('is-error');
    expect(standaloneHtml).not.toContain('data-error');
    expect(standaloneHtml).not.toContain('aria-invalid');
    expect(standaloneHtml).not.toContain('aria-describedby');
  });
});

describe('QuickForm and GroupExpenseFormScreen accessibility', () => {
  it('links AmountRow input to its InlineError ID via aria-invalid and aria-describedby', () => {
    const errorHtml = renderToStaticMarkup(
      React.createElement(AmountRow, {
        currency: 'USD',
        value: '',
        onChangeText: () => {},
        error: 'Enter an amount.',
      }),
    );

    const errorIdMatch = errorHtml.match(/<p id="([^"]+)" role="alert"/);
    expect(errorIdMatch).not.toBeNull();
    const errorId = errorIdMatch![1]!;
    expect(errorHtml).toContain('aria-invalid="true"');
    expect(errorHtml).toContain(`aria-describedby="${errorId}"`);
    expect(errorHtml).toContain('Enter an amount.');

    const cleanHtml = renderToStaticMarkup(
      React.createElement(AmountRow, {
        currency: 'USD',
        value: '25',
        onChangeText: () => {},
      }),
    );
    expect(cleanHtml).not.toContain('aria-invalid');
    expect(cleanHtml).not.toContain('aria-describedby');
    expect(cleanHtml).not.toContain('role="alert"');
  });

  it('supports id on InlineError and describedBy/aria-describedby on FieldChip without aria-invalid on button', () => {
    const errHtml = renderToStaticMarkup(
      React.createElement(InlineError, { id: 'custom-err', text: 'Required' }),
    );
    expect(errHtml).toContain('id="custom-err"');
    expect(errHtml).toContain('role="alert"');

    const chipHtml = renderToStaticMarkup(
      React.createElement(FieldChip, {
        icon: null,
        placeholder: 'Account',
        label: 'Account',
        invalid: true,
        describedBy: 'account-err',
        onPress: () => {},
      }),
    );
    expect(chipHtml).toContain('aria-describedby="account-err"');
    expect(chipHtml).toContain('data-invalid="true"');
    expect(chipHtml).not.toContain('aria-invalid');
  });

  it('links GroupExpenseFormScreen title input and invalid chips to their InlineError IDs', () => {
    const composer = {
      amount: '',
      title: '',
      merchant: '',
      note: '',
      categoryId: '',
      accountId: '',
      occurredAt: Date.UTC(2026, 0, 1),
      method: 'equal' as const,
      payerIds: ['u1'],
      payerAmounts: {},
      participantIds: ['u1'],
      basis: {},
      itemize: false,
      items: [],
      itemErrors: {},
      draft: {
        totalMinor: 1000n,
        preview: [{ userId: 'u1', amountMinor: 1000n }],
        allocation: { tone: 'positive' as const, label: 'Balanced' },
      },
      payerDraft: {
        allocation: { tone: 'positive' as const, label: 'Balanced' },
      },
      stepErrors: {
        amount: 'Enter an amount.',
        details: 'Add a title.',
        paid: 'Pick who paid.',
        split: 'Split must match total.',
      },
      validation: 'Fix errors.',
      set: vi.fn(),
      setMethod: vi.fn(),
      toggleParticipant: vi.fn(),
      setAllParticipants: vi.fn(),
      setBasis: vi.fn(),
      togglePayer: vi.fn(),
      setPayerAmount: vi.fn(),
      setItemize: vi.fn(),
      setItems: vi.fn(),
    } as unknown as groupExpenseVm.GroupExpenseFormScreenProps['composer'];

    const props: groupExpenseVm.GroupExpenseFormScreenProps = {
      signedIn: true,
      groups: [{ id: 'g1', name: 'Trip', currency: 'USD' }],
      selectedGroupId: 'g1',
      currency: 'USD',
      accounts: [],
      members: [{ userId: 'u1', name: 'Alice' }],
      currentUserId: 'u1',
      composer,
      onSubmit: vi.fn(),
      onBack: vi.fn(),
    };

    const spy = vi
      .spyOn(groupExpenseVm, 'useGroupExpenseFormViewModel')
      .mockImplementation((p) => ({
        ...groupExpenseVm.deriveGroupExpenseFormViewModel(p, {
          tried: true,
          extras: { note: false, merchant: false },
        }),
        sheet: null,
        setSheet: vi.fn(),
        tried: true,
        setTried: vi.fn(),
        extras: { note: false, merchant: false },
        setExtras: vi.fn(),
        toggleExtra: vi.fn(),
        submit: vi.fn(),
      }));

    try {
      const html = renderToStaticMarkup(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(GroupExpenseFormScreen, props),
        ),
      );

      // Title input linked to its InlineError
      const titleErrMatch = html.match(/<p id="([^"]+)" role="alert"[^>]*>Add a title\.<\/p>/);
      expect(titleErrMatch).not.toBeNull();
      const titleErrId = titleErrMatch![1]!;
      expect(html).toMatch(
        new RegExp(
          `<input[^>]*aria-label="Title"[^>]*aria-invalid="true"[^>]*aria-describedby="${titleErrId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`,
        ),
      );

      // Account chip linked to No USD account. InlineError
      const accountErrMatch = html.match(/<p id="([^"]+)" role="alert"[^>]*>No USD account\.<\/p>/);
      expect(accountErrMatch).not.toBeNull();
      const accountErrId = accountErrMatch![1]!;
      expect(html).toMatch(
        new RegExp(
          `<button[^>]*aria-label="Account: Account"[^>]*aria-describedby="${accountErrId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`,
        ),
      );

      // Paid by and Split chips linked to their shared InlineError
      const splitErrMatch = html.match(
        /<p id="([^"]+)" role="alert"[^>]*>Split must match total\.<\/p>/,
      );
      expect(splitErrMatch).not.toBeNull();
      const splitErrId = splitErrMatch![1]!;
      const escapedSplitErrId = splitErrId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(html).toMatch(
        new RegExp(
          `<button[^>]*aria-label="Paid by:[^"]*"[^>]*aria-describedby="${escapedSplitErrId}"`,
        ),
      );
      expect(html).toMatch(
        new RegExp(
          `<button[^>]*aria-label="Split:[^"]*"[^>]*aria-describedby="${escapedSplitErrId}"`,
        ),
      );

      // Native buttons must never carry aria-invalid
      const buttons = html.match(/<button\b[^>]*>/g) ?? [];
      for (const button of buttons) {
        expect(button).not.toContain('aria-invalid');
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Auth pages Field accessibility', () => {
  it('renders verify page with programmatic label for InputOTP and mounted alert without aria-live="polite"', () => {
    const html = renderToStaticMarkup(React.createElement(VerifyPage));
    expect(html).toContain('<label for="verify-code" class="finapp-label">Six-digit code</label>');
    expect(html).toContain('id="verify-code"');
    expect(html).toContain('id="verify-code-error"');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-live="polite"');
    // No aria-describedby when error is empty
    expect(html).not.toContain('aria-describedby="verify-code-error"');
  });

  it('renders forgot-password page with Field-bound email label and mounted alert without aria-live="polite"', () => {
    const html = renderToStaticMarkup(React.createElement(ForgotPasswordPage));
    expect(html).toContain('<label for="email" class="finapp-label">Email</label>');
    expect(html).toContain('id="email"');
    expect(html).toContain('id="email-error"');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-live="polite"');
    expect(html).not.toContain('aria-describedby="email-error"');
  });

  it('renders two-factor page with mounted FormMessage alert and without aria-live="polite"', () => {
    const html = renderToStaticMarkup(React.createElement(TwoFactorPage));
    expect(html).toContain('finapp-form-message--error');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-live="polite"');
  });
});

describe('Developer settings accessibility', () => {
  it('renders <legend> as the first child of every <fieldset> in ScopePicker', () => {
    const html = renderToStaticMarkup(
      React.createElement(ScopePicker, {
        value: ['profile:read'],
        onChange: () => {},
      }),
    );
    const fieldsets = html.match(/<fieldset\b[^>]*>[\s\S]*?<\/fieldset>/g) ?? [];
    expect(fieldsets.length).toBeGreaterThan(0);
    for (const fieldset of fieldsets) {
      expect(fieldset).toMatch(/^<fieldset\b[^>]*><legend>[^<]+<\/legend>/);
      expect(fieldset).not.toContain('<strong>');
    }
  });

  it('renders mounted FormMessage alert regions in TokensSection, WebhooksSection, and AppsSection', () => {
    for (const Component of [TokensSection, WebhooksSection, AppsSection]) {
      const html = renderToStaticMarkup(React.createElement(Component, { live: false }));
      expect(html).toContain('finapp-form-message--error');
      expect(html).toContain('role="alert"');
      expect(html).not.toContain('aria-live="polite"');
    }
  });
});
