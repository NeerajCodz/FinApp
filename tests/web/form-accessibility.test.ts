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
  Textarea,
} from '../../packages/ui/src/web/index';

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
}));

import { ForgotPasswordForm } from '@/components/auth/ForgotPasswordForm';
import { EmailVerificationForm, TwoFactorVerificationForm } from '@/components/auth/OtpForm';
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
});

describe('Auth forms accessibility', () => {
  it('links email input and mounted alert FormMessage in ForgotPasswordForm', () => {
    const html = renderToStaticMarkup(React.createElement(ForgotPasswordForm, {}));
    expect(html).toContain('<label for="email" class="finapp-label">Email address</label>');
    expect(html).toContain('id="email"');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-live="polite"');
  });

  it('replaces span labels with programmatic Label htmlFor in OtpForm', () => {
    for (const element of [
      React.createElement(EmailVerificationForm, {
        email: 'user@example.com',
        next: 'dashboard',
      }),
      React.createElement(TwoFactorVerificationForm, { challengeId: 'challenge-1' }),
    ]) {
      const html = renderToStaticMarkup(element);
      expect(html).not.toContain('<span class="auth-label">');
      const labelMatch = html.match(
        /<label for="([^"]+)" class="finapp-label">Six-digit code<\/label>/,
      );
      expect(labelMatch).not.toBeNull();
      const controlId = labelMatch![1];
      expect(html).toContain(`id="${controlId}"`);
      expect(html).toContain('role="alert"');
      expect(html).not.toContain('aria-live="polite"');
    }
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
