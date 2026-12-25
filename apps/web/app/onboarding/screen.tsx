'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react';
import { Button, Input, Label, Sheet } from '@finapp/ui/web';
import { FinappLogo, seedStarterCategoriesLocally } from '@finapp/ui/finance';
import { currencies } from '@convex/shared/validators';
import { parseMinor } from '@convex/shared/money';
import {
  normalizeUsername,
  resolveUsageMode,
  usernameProblem,
  usernameProblemText,
  type UsageMode,
} from '@convex/users/domain';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import {
  commitLocalWrite,
  readLocal,
  upsertCloudPage,
  type LocalRecord,
} from '@/lib/offline/repository';
import { pendingGroupInvitationPath, safeMcpReturnPath } from '@/lib/authRoutes';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Profile = LocalRecord & {
  displayName?: string;
  username?: string;
  defaultCurrency?: string;
  timezone?: string;
  avatarId?: string;
  gender?: 'neutral' | 'male' | 'female';
};
type Settings = LocalRecord & {
  currency?: string;
  timezone?: string;
  usageMode?: UsageMode;
};
type Currency = (typeof currencies)[number];
type AccountType = 'cash' | 'bank' | 'card' | 'wallet' | 'loan' | 'other';

const totalSteps = 3;
const maxInt64 = 9_223_372_036_854_775_807n;
const OFFLINE_USERNAME_COPY =
  'You are offline. You can choose a username later in Settings when you reconnect.';

const accountTypes: readonly { value: AccountType; label: string }[] = [
  { value: 'bank', label: 'Bank' },
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'loan', label: 'Loan' },
  { value: 'other', label: 'Other' },
];

const currencyCountries: Record<Currency, string> = {
  INR: 'India',
  USD: 'United States',
  EUR: 'Eurozone',
  GBP: 'United Kingdom',
  JPY: 'Japan',
  AUD: 'Australia',
  CAD: 'Canada',
  CHF: 'Switzerland',
  CNY: 'China',
  HKD: 'Hong Kong',
  SGD: 'Singapore',
  AED: 'United Arab Emirates',
  SAR: 'Saudi Arabia',
  NZD: 'New Zealand',
  SEK: 'Sweden',
  NOK: 'Norway',
  DKK: 'Denmark',
  ZAR: 'South Africa',
  BRL: 'Brazil',
  MXN: 'Mexico',
  KRW: 'South Korea',
  TRY: 'Türkiye',
  THB: 'Thailand',
  PLN: 'Poland',
  IDR: 'Indonesia',
  MYR: 'Malaysia',
};

function currencyLabel(currency: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(currency) ?? currency;
  } catch {
    return currency;
  }
}

export default function OnboardingPage() {
  const [step, setStep] = React.useState(0);
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  const auth = useConvexAuth();
  const { userId, isConnected } = useBrowserSync();
  const { records: profiles } = useLocalRecords<Profile>('profile');
  const { records: settingsRecords } = useLocalRecords<Settings>('settings');
  const profile = profiles[0];
  const settings = settingsRecords[0];
  const router = useRouter();
  const verification = useQuery(api.users.queries.current, {});
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReturnTo(safeMcpReturnPath(params.get('returnTo')));
    if (auth.isLoading || verification === undefined) return;
    if (!auth.isAuthenticated) router.replace('/sign-in');
    else if (verification?.emailVerificationTime === undefined) {
      router.replace(
        `/verify?email=${encodeURIComponent(verification?.email ?? '')}&next=onboarding`,
      );
    }
  }, [auth.isAuthenticated, auth.isLoading, router, verification]);
  const updateUser = useMutation(api.users.mutations.update);
  const [currencyOpen, setCurrencyOpen] = React.useState(false);
  const [currency, setCurrency] = React.useState<Currency>(
    Intl.NumberFormat().resolvedOptions().locale.startsWith('en-US') ? 'USD' : 'INR',
  );
  const [currencySearch, setCurrencySearch] = React.useState('');
  const [mode, setMode] = React.useState<UsageMode>('personal');
  const [accountName, setAccountName] = React.useState('');
  const [accountType, setAccountType] = React.useState<AccountType>('bank');
  const [customAccountType, setCustomAccountType] = React.useState('');
  const [openingBalance, setOpeningBalance] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const initializedSettingsMode = React.useRef(false);
  const initializedDisplayName = React.useRef(false);
  const initializedUsername = React.useRef(false);

  React.useEffect(() => {
    if (!initializedDisplayName.current && profile?.displayName) {
      initializedDisplayName.current = true;
      setDisplayName(profile.displayName);
    }
    if (!initializedUsername.current && profile?.username) {
      initializedUsername.current = true;
      setUsername(profile.username);
    }
  }, [profile?.displayName, profile?.username]);

  React.useEffect(() => {
    if (!initializedSettingsMode.current && settings?.usageMode) {
      initializedSettingsMode.current = true;
      setMode(resolveUsageMode(settings));
    }
  }, [settings]);

  const handle = normalizeUsername(username);
  const query = currencySearch.trim().toLowerCase();
  const currencyOptions = currencies.filter((code) =>
    `${currencyCountries[code]} ${code} ${currencyLabel(code)}`.toLowerCase().includes(query),
  );
  const usernameIssue = mode === 'shared' && isConnected && handle ? usernameProblem(handle) : null;
  const canContinue = step !== 2 || (!!displayName.trim() && usernameIssue === null);

  function parseOpeningBalance(): bigint | null {
    const trimmedBalance = openingBalance.trim();
    if (!trimmedBalance) return 0n;
    try {
      const minor = parseMinor(trimmedBalance, currency);
      if (minor < 0n || minor > maxInt64) return null;
      return minor;
    } catch {
      return null;
    }
  }

  function advance() {
    setError('');
    if (step === 1 && accountName.trim()) {
      if (parseOpeningBalance() === null) {
        setError('Enter a valid non-negative opening balance.');
        return;
      }
      if (accountType === 'other' && customAccountType.trim().length > 40) {
        setError('Custom account type must be 40 characters or fewer.');
        return;
      }
    }
    if (step === 2) {
      if (!displayName.trim()) {
        setError('Enter the name you want to use in Finapp.');
        return;
      }
      if (usernameIssue) {
        setError(usernameProblemText(usernameIssue));
        return;
      }
    }
    if (step < totalSteps - 1) setStep((current) => current + 1);
    else void finish();
  }

  async function finish() {
    if (!userId || !auth.isAuthenticated || saving) return;
    const trimmedDisplayName = displayName.trim();
    if (!trimmedDisplayName) {
      setError('Enter the name you want to use in Finapp.');
      return;
    }
    const existingUsername = normalizeUsername(profile?.username ?? '');
    const shouldUpdateUsername =
      mode === 'shared' && isConnected && Boolean(handle) && handle !== existingUsername;
    if (shouldUpdateUsername && usernameIssue) {
      setError(usernameProblemText(usernameIssue));
      return;
    }
    const trimmedAccountName = accountName.trim();
    const openingBalanceMinor = trimmedAccountName ? parseOpeningBalance() : 0n;
    if (trimmedAccountName && openingBalanceMinor === null) {
      setError('Enter a valid non-negative opening balance.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const timezone =
        profile?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const avatarId = profile?.avatarId || 'AV0';
      const gender = profile?.gender || 'neutral';
      if (shouldUpdateUsername) {
        const updated = await updateUser({ username: handle });
        await upsertCloudPage(userId, 'profile', [updated as unknown as LocalRecord]);
      }
      const update = {
        displayName: trimmedDisplayName,
        defaultCurrency: currency,
        timezone,
        avatarId,
        gender,
        usageMode: mode,
      };
      const profileId = String(profile?.id ?? profile?._id ?? userId);
      const settingsRecord: LocalRecord = {
        ...(settings ?? {
          id: `settings:${userId}`,
          ownerId: userId,
          userId,
        }),
        currency,
        timezone,
        usageMode: mode,
      };
      const nextProfileRecord = {
        ...(profile ?? {}),
        id: profileId,
        ownerId: userId,
        displayName: trimmedDisplayName,
        defaultCurrency: currency,
        timezone,
        avatarId,
        gender,
        ...(shouldUpdateUsername ? { username: handle } : {}),
      };
      await commitLocalWrite(userId, 'profile', 'user.update', nextProfileRecord, update, {
        recordId: profileId,
        relatedRecords: [{ entityType: 'settings', record: settingsRecord }],
      });
      const existingCategories = await readLocal(userId, 'category');
      await seedStarterCategoriesLocally({
        userId,
        existingCategories,
        profile: nextProfileRecord,
        profileRecordId: profileId,
        commitWrite: commitLocalWrite,
      });
      if (trimmedAccountName && openingBalanceMinor !== null) {
        const now = Date.now();
        const customType =
          accountType === 'other' ? customAccountType.trim() || 'Other' : undefined;
        await commitLocalWrite(
          userId,
          'account',
          'account.create',
          {
            ownerId: userId,
            name: trimmedAccountName,
            type: accountType,
            ...(customType ? { customType } : {}),
            currency,
            openingBalanceMinor,
            balanceMinor: openingBalanceMinor,
            isIncludedInTotal: true,
            createdAt: now,
            updatedAt: now,
          },
          {
            name: trimmedAccountName,
            type: accountType,
            ...(customType ? { customType } : {}),
            currency,
            openingBalanceMinor,
            isIncludedInTotal: true,
          },
        );
      }
      router.replace(
        returnTo ?? pendingGroupInvitationPath() ?? (mode === 'shared' ? '/groups' : '/dashboard'),
      );
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not save your profile.'));
    } finally {
      setSaving(false);
    }
  }

  if (auth.isLoading || (auth.isAuthenticated && !userId)) {
    return (
      <main className="auth-layout">
        <section className="auth-content" aria-labelledby="auth-title">
          <div className="auth-topline">
            <Link href="/" className="brand auth-brand" aria-label="Finapp home">
              <FinappLogo size={28} decorative />
              <span>finapp</span>
            </Link>
          </div>
          <div className="auth-card">
            <span className="auth-eyebrow">SETTING UP YOUR SPACE</span>
            <h1 id="auth-title">Almost there.</h1>
            <p className="auth-description">Connecting your private workspace.</p>
            <p role="status" aria-live="polite">
              Preparing your account…
            </p>
          </div>
          <span className="auth-legal">Your profile stays yours.</span>
        </section>
      </main>
    );
  }
  if (!auth.isAuthenticated || !userId) {
    return (
      <main className="auth-layout">
        <section className="auth-content" aria-labelledby="auth-title">
          <div className="auth-topline">
            <Link href="/" className="brand auth-brand" aria-label="Finapp home">
              <FinappLogo size={28} decorative />
              <span>finapp</span>
            </Link>
          </div>
          <div className="auth-card">
            <span className="auth-eyebrow">ACCOUNT SETUP</span>
            <h1 id="auth-title">Sign in to continue.</h1>
            <p className="auth-description">Your account session is needed to finish setup.</p>
            <p role="alert">This setup link is only available after verifying your account.</p>
            <Link className="auth-back-link" href="/sign-in">
              Return to sign in
            </Link>
          </div>
          <span className="auth-legal">
            Your account stays yours. <Link href="/privacy">Read our privacy notes</Link>
          </span>
        </section>
      </main>
    );
  }
  if (auth.isAuthenticated && verification?.emailVerificationTime === undefined) return null;

  const copy: readonly [string, string][] = [
    [
      'How will you use Finapp?',
      'Choose your starting focus and everyday currency. You can change both anytime in Settings.',
    ],
    [
      'Add your first account.',
      'Optional for now. Choose an account type and opening balance, or skip and add one later.',
    ],
    [
      'What should we call you?',
      mode === 'shared'
        ? 'Confirm your display name and optionally claim a @handle so friends can invite you to groups.'
        : 'Confirm your display name. You can customize your avatar and profile anytime in Settings.',
    ],
  ];

  return (
    <main className="auth-layout">
      <section className="auth-content" aria-labelledby="auth-title">
        <div className="auth-topline">
          <Button
            type="button"
            variant="ghost"
            aria-label="Go back"
            onPress={() => {
              if (step > 0) {
                setError('');
                setStep((current) => current - 1);
              } else {
                router.back();
              }
            }}
          >
            <ArrowLeft size={16} />
          </Button>
          <Link href="/" className="brand auth-brand" aria-label="Finapp home">
            <FinappLogo size={28} decorative />
            <span>finapp</span>
          </Link>
          <span className="auth-eyebrow">
            YOUR FINAPP · {step + 1} / {totalSteps}
          </span>
        </div>
        <div
          className="auth-progress"
          role="progressbar"
          aria-label="Onboarding progress"
          aria-valuemin={1}
          aria-valuemax={totalSteps}
          aria-valuenow={step + 1}
        >
          <span style={{ width: `${((step + 1) / totalSteps) * 100}%` }} />
        </div>
        <div className="auth-card">
          <h1 id="auth-title">{copy[step][0]}</h1>
          <p className="auth-description">{copy[step][1]}</p>
          <div className="auth-form">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                advance();
              }}
              noValidate
              className="auth-form"
            >
              {step === 0 && (
                <>
                  <div className="auth-field">
                    <Label>Workspace focus</Label>
                    <div
                      className="auth-focus-toggle"
                      role="radiogroup"
                      aria-label="Workspace focus"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === 'personal'}
                        onClick={() => setMode('personal')}
                      >
                        Personal
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === 'shared'}
                        onClick={() => setMode('shared')}
                      >
                        Personal + groups
                      </button>
                    </div>
                    <span className="auth-helper">
                      {mode === 'shared'
                        ? 'Sets up shared spaces alongside your personal accounts for effortless group splitting.'
                        : 'Keeps your home view focused on solo tracking. Groups stay available whenever you need them.'}
                    </span>
                  </div>
                  <div className="auth-field">
                    <Label id="onboarding-country-label">Country and currency</Label>
                    <button
                      type="button"
                      className="auth-currency-trigger"
                      aria-labelledby="onboarding-country-label onboarding-country-value"
                      aria-haspopup="listbox"
                      aria-expanded={currencyOpen}
                      onClick={() => setCurrencyOpen(true)}
                    >
                      <span id="onboarding-country-value">
                        {currencyCountries[currency]} — {currency}
                      </span>
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                    <span className="auth-helper">Auto-detected from your device</span>
                  </div>
                </>
              )}
              {step === 1 && (
                <>
                  <div className="auth-field">
                    <Label htmlFor="account-name">Account name · optional</Label>
                    <Input
                      id="account-name"
                      autoComplete="off"
                      placeholder="HDFC, Cash, Savings"
                      value={accountName}
                      onChangeText={(value) => {
                        setAccountName(value);
                        setError('');
                      }}
                    />
                  </div>
                  <div className="auth-field">
                    <Label>Account type</Label>
                    <div className="auth-account-types" role="radiogroup" aria-label="Account type">
                      {accountTypes.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={accountType === option.value}
                          onClick={() => {
                            setAccountType(option.value);
                            setError('');
                          }}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {accountType === 'other' && (
                    <div className="auth-field">
                      <Label htmlFor="custom-account-type">Custom type · optional</Label>
                      <Input
                        id="custom-account-type"
                        autoComplete="off"
                        placeholder="Savings, Investment, Crypto"
                        value={customAccountType}
                        onChangeText={(value) => {
                          setCustomAccountType(value);
                          setError('');
                        }}
                      />
                    </div>
                  )}
                  <div className="auth-field">
                    <Label htmlFor="opening-balance">Opening balance ({currency}) · optional</Label>
                    <Input
                      id="opening-balance"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0.00"
                      value={openingBalance}
                      onChangeText={(value) => {
                        setOpeningBalance(value);
                        setError('');
                      }}
                    />
                  </div>
                </>
              )}
              {step === 2 && (
                <>
                  <div className="auth-field">
                    <Label htmlFor="display-name">Display name</Label>
                    <Input
                      id="display-name"
                      autoComplete="name"
                      placeholder="Your name"
                      value={displayName}
                      onChangeText={(value) => {
                        initializedDisplayName.current = true;
                        setDisplayName(value);
                        setError('');
                      }}
                    />
                  </div>
                  {mode === 'shared' && (
                    <div className="auth-field">
                      <Label htmlFor="username">Username · optional</Label>
                      <Input
                        id="username"
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        placeholder="@neeraj"
                        value={username}
                        onChangeText={(value) => {
                          initializedUsername.current = true;
                          setUsername(value);
                          setError('');
                        }}
                        error={!!usernameIssue}
                        disabled={!isConnected}
                      />
                      {!isConnected ? (
                        <span className="auth-helper" role="status">
                          {OFFLINE_USERNAME_COPY}
                        </span>
                      ) : usernameIssue ? (
                        <span className="auth-helper" role="status">
                          {usernameProblemText(usernameIssue)}
                        </span>
                      ) : handle ? (
                        <span className="auth-helper auth-handle">You will share as @{handle}</span>
                      ) : (
                        <span className="auth-helper">
                          Optional. Friends can use your @handle to invite you to groups.
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
              {error && (
                <p className="auth-error" role="alert" aria-live="polite">
                  {error}
                </p>
              )}
              <div className="auth-step-actions">
                <Button
                  type="submit"
                  size="lg"
                  disabled={saving || !canContinue}
                  aria-busy={saving}
                >
                  {saving ? 'Saving…' : step === totalSteps - 1 ? 'Enter Finapp' : 'Continue'}{' '}
                  <ArrowRight size={16} />
                </Button>
                {step === 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={saving}
                    onPress={() => {
                      setAccountName('');
                      setOpeningBalance('');
                      setCustomAccountType('');
                      setError('');
                      setStep(2);
                    }}
                  >
                    Skip for now
                  </Button>
                )}
              </div>
            </form>
            <Sheet
              visible={currencyOpen}
              title="Choose country and currency"
              onClose={() => {
                setCurrencyOpen(false);
                setCurrencySearch('');
              }}
            >
              <Input
                autoComplete="off"
                aria-label="Search countries and currencies"
                placeholder="Search India, INR, rupee…"
                value={currencySearch}
                onChangeText={setCurrencySearch}
              />
              <div
                className="auth-currency-list"
                role="listbox"
                aria-label="Choose country and currency"
              >
                {currencyOptions.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="option"
                    aria-selected={currency === item}
                    className={currency === item ? 'is-selected' : ''}
                    onClick={() => {
                      setCurrency(item);
                      setCurrencyOpen(false);
                      setCurrencySearch('');
                    }}
                  >
                    {currencyCountries[item]} — {item}
                  </button>
                ))}
                {!currencyOptions.length && <p>No matching country or currency.</p>}
              </div>
            </Sheet>
          </div>
        </div>
      </section>
    </main>
  );
}
