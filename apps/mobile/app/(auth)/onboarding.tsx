import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deviceTimezone, seedStarterCategoriesLocally } from '@finapp/ui/finance';
import { router, useLocalSearchParams } from 'expo-router';
import { api } from '@convex/_generated/api';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { currencies } from '@convex/shared/validators';
import {
  normalizeUsername,
  resolveUsageMode,
  usernameProblem,
  usernameProblemText,
  type UsageMode,
} from '@convex/users/domain';
import { parseMinor } from '@/lib/money';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import { readLocal, upsertCloudPage, type LocalRecord } from '@/local/repository';
import { Button, Input, Label, Progress, Tabs, Typography, useTheme } from '@finapp/ui/native';
import { AuthScaffold } from '@/components/auth/AuthScaffold';
import { AuthError, AuthSubmit } from '@/components/auth/AuthFields';
import { isAuthReturnPath, isGroupInvitationToken } from '@/lib/authRoutes';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type CurrencyCode = (typeof currencies)[number];
type AccountType = 'cash' | 'bank' | 'card' | 'wallet' | 'loan' | 'other';

const localeCurrency: CurrencyCode = Intl.NumberFormat()
  .resolvedOptions()
  .locale.startsWith('en-US')
  ? 'USD'
  : 'INR';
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

const currencyCountries: Record<CurrencyCode, string> = {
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
    const parts = new Intl.DisplayNames(['en'], { type: 'currency' });
    return parts.of(currency) ?? currency;
  } catch {
    return currency;
  }
}

export default function OnboardingScreen() {
  const { nextGroupInviteToken: rawInviteToken, next: rawMcpReturnPath } = useLocalSearchParams<{
    nextGroupInviteToken?: string;
    next?: string;
  }>();
  const inviteToken = isGroupInvitationToken(rawInviteToken) ? rawInviteToken : undefined;
  const mcpReturnPath = isAuthReturnPath(rawMcpReturnPath) ? rawMcpReturnPath : undefined;
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<UsageMode>('personal');
  const [currency, setCurrency] = useState<CurrencyCode>(localeCurrency);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [currencySearch, setCurrencySearch] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('bank');
  const [customAccountType, setCustomAccountType] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [timezone, setTimezone] = useState(() => deviceTimezone());
  const { userId, isConnected } = useLocalSync();
  const profileState = useLocalRecords<LocalRecord>(userId, 'profile');
  const settingsState = useLocalRecords<LocalRecord>(userId, 'settings');
  const profile = profileState.data?.[0];
  const settings = settingsState.data?.[0];
  const auth = useConvexAuth();
  const verification = useQuery(api.users.queries.current, {});
  const updateUser = useMutation(api.users.mutations.update);
  const initializedSettingsMode = React.useRef(false);
  const initializedDisplayName = React.useRef(false);
  const initializedUsername = React.useRef(false);
  const initializedTimezone = React.useRef(false);

  React.useEffect(() => {
    if (auth.isLoading || verification === undefined) return;
    if (!auth.isAuthenticated) {
      router.replace(
        inviteToken
          ? {
              pathname: '/(auth)/sign-in',
              params: {
                nextGroupInviteToken: inviteToken,
                ...(mcpReturnPath ? { next: mcpReturnPath } : {}),
              },
            }
          : mcpReturnPath
            ? { pathname: '/(auth)/sign-in', params: { next: mcpReturnPath } }
            : '/(auth)/sign-in',
      );
    } else if (verification?.emailVerificationTime === undefined) {
      router.replace({
        pathname: '/(auth)/verify',
        params: {
          email: verification?.email ?? '',
          next: mcpReturnPath,
          nextStep: 'onboarding',
          ...(inviteToken ? { nextGroupInviteToken: inviteToken } : {}),
        },
      });
    }
  }, [auth.isAuthenticated, auth.isLoading, inviteToken, mcpReturnPath, verification]);

  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();

  React.useEffect(() => {
    if (!initializedDisplayName.current && typeof profile?.displayName === 'string') {
      initializedDisplayName.current = true;
      setDisplayName(profile.displayName);
    }
    if (!initializedUsername.current && typeof profile?.username === 'string') {
      initializedUsername.current = true;
      setUsername(profile.username);
    }
    if (!initializedTimezone.current && typeof profile?.timezone === 'string') {
      initializedTimezone.current = true;
      setTimezone(profile.timezone);
    }
  }, [profile?.displayName, profile?.timezone, profile?.username]);

  React.useEffect(() => {
    if (!initializedSettingsMode.current && settings?.usageMode) {
      initializedSettingsMode.current = true;
      setMode(resolveUsageMode(settings));
    }
  }, [settings]);

  const handle = normalizeUsername(username);
  const normalizedCurrencySearch = currencySearch.trim().toLowerCase();
  const currencyOptions = currencies.filter((code) => {
    const searchable = `${currencyCountries[code]} ${code} ${currencyLabel(code)}`.toLowerCase();
    return searchable.includes(normalizedCurrencySearch);
  });
  const usernameIssue = mode === 'shared' && isConnected && handle ? usernameProblem(handle) : null;
  const canContinue = step !== 2 || (!!displayName.trim() && usernameIssue === null);
  const continueDisabled =
    pending ||
    (step === totalSteps - 1 && (!userId || profileState.loading || !!profileState.error));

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

  function goBack() {
    if (pending) return;
    setError('');
    if (step === 0) {
      if (router.canGoBack()) router.back();
      else
        router.replace(
          inviteToken
            ? { pathname: '/(auth)/sign-in', params: { nextGroupInviteToken: inviteToken } }
            : '/(auth)/sign-in',
        );
    } else {
      setStep((current) => current - 1);
    }
  }

  function skipAccount() {
    if (pending) return;
    setAccountName('');
    setOpeningBalance('');
    setCustomAccountType('');
    setError('');
    setStep(2);
  }

  async function goForward() {
    setError('');
    if (pending || continueDisabled) return;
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
        setError('Enter your display name.');
        return;
      }
      if (usernameIssue) {
        setError(usernameProblemText(usernameIssue));
        return;
      }
    }
    if (step < totalSteps - 1) {
      setStep((current) => current + 1);
      return;
    }

    const trimmedAccountName = accountName.trim();
    const openingBalanceMinor = trimmedAccountName ? parseOpeningBalance() : 0n;
    if (trimmedAccountName && openingBalanceMinor === null) {
      setError('Enter a valid non-negative opening balance.');
      return;
    }

    setPending(true);
    try {
      if (!userId) throw new Error('AUTH_REQUIRED');
      const existingUsername = normalizeUsername(String(profile?.username ?? ''));
      const shouldUpdateUsername =
        mode === 'shared' && isConnected && Boolean(handle) && handle !== existingUsername;
      if (shouldUpdateUsername) {
        const updated = await updateUser({ username: handle });
        await upsertCloudPage(userId, 'profile', [updated as unknown as LocalRecord]);
      }
      const resolvedTimezone = typeof profile?.timezone === 'string' ? profile.timezone : timezone;
      const avatarId = typeof profile?.avatarId === 'string' ? profile.avatarId : 'AV0';
      const gender =
        profile?.gender === 'neutral' || profile?.gender === 'male' || profile?.gender === 'female'
          ? profile.gender
          : 'neutral';
      const profileUpdate = {
        displayName: displayName.trim(),
        defaultCurrency: currency,
        timezone: resolvedTimezone,
        avatarId,
        gender,
        usageMode: mode,
      };
      const settingsRecord: LocalRecord = {
        ...(settings ?? {
          id: `settings:${userId}`,
          ownerId: userId,
          userId,
        }),
        currency,
        timezone: resolvedTimezone,
        usageMode: mode,
      };
      const profileRecordId = String(profile?.id ?? profile?._id ?? userId);
      const nextProfileRecord = {
        ...(profile ?? {}),
        id: profileRecordId,
        ownerId: userId,
        displayName: profileUpdate.displayName,
        defaultCurrency: currency,
        timezone: resolvedTimezone,
        avatarId,
        gender,
        ...(shouldUpdateUsername ? { username: handle } : {}),
      };
      await commitLocalWrite(userId, 'profile', 'user.update', nextProfileRecord, profileUpdate, {
        recordId: profileRecordId,
        relatedRecords: [{ entityType: 'settings', record: settingsRecord }],
      });
      const existingCategories = await readLocal(userId, 'category');
      await seedStarterCategoriesLocally({
        userId,
        existingCategories,
        profile: nextProfileRecord,
        profileRecordId,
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
        inviteToken
          ? { pathname: '/group/invite', params: { token: inviteToken } }
          : mcpReturnPath
            ? (mcpReturnPath as never)
            : mode === 'shared'
              ? '/(tabs)/groups'
              : '/(tabs)',
      );
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not save your profile'));
    } finally {
      setPending(false);
    }
  }

  const titles = [
    'How will you\nuse Finapp?',
    'Start with\none account.',
    'What should\nwe call you?',
  ];
  const descriptions = [
    'Choose your starting focus and everyday currency. You can change both anytime in Settings.',
    'Optional for now. Choose an account type and opening balance, or skip and add one later.',
    mode === 'shared'
      ? 'Confirm your display name and optionally claim a @handle so friends can invite you to groups.'
      : 'Confirm your display name. You can customize your avatar and profile anytime in Settings.',
  ];

  if (
    auth.isLoading ||
    verification === undefined ||
    verification?.emailVerificationTime === undefined
  )
    return null;
  return (
    <>
      <AuthScaffold
        eyebrow="Your Finapp"
        title={titles[step]}
        description={descriptions[step]}
        onBack={goBack}
        headerRight={
          <Typography
            variant="small"
            style={{ fontVariant: ['tabular-nums'], color: tokens.primary }}
          >
            {step + 1} / {totalSteps}
          </Typography>
        }
      >
        <Progress value={((step + 1) / totalSteps) * 100} color={tokens.primary} height={3} />
        {step === 0 && (
          <View style={{ gap: 16 }}>
            <View style={{ gap: 8 }}>
              <Label style={{ marginBottom: 0 }}>Workspace focus</Label>
              <Tabs
                value={mode}
                onChange={(value) => {
                  if (!pending) setMode(value as UsageMode);
                }}
                tabs={[
                  { label: 'Personal', value: 'personal' },
                  { label: 'Personal + groups', value: 'shared' },
                ]}
              />
              <Typography variant="small">
                {mode === 'shared'
                  ? 'Sets up shared spaces alongside your personal accounts for effortless group splitting.'
                  : 'Keeps your home view focused on solo tracking. Groups stay available whenever you need them.'}
              </Typography>
            </View>
            <View style={{ gap: 8 }}>
              <Label style={{ marginBottom: 0 }}>Country and currency</Label>
              <Button
                accessibilityLabel="Choose country and currency"
                size="lg"
                variant="outline"
                onPress={() => setCurrencyOpen(true)}
                style={{ justifyContent: 'flex-start' }}
              >
                {currencyCountries[currency]} — {currency}
              </Button>
              <Typography variant="small" style={{ color: tokens.foregroundMuted }}>
                Auto-detected from your device
              </Typography>
            </View>
          </View>
        )}
        {step === 1 && (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <Label style={{ marginBottom: 0 }}>Account name · optional</Label>
              <Input
                accessibilityLabel="Account name"
                autoFocus
                autoComplete="off"
                placeholder="HDFC, Cash, Savings"
                value={accountName}
                onChangeText={(value) => {
                  setAccountName(value);
                  setError('');
                }}
                returnKeyType="next"
              />
            </View>
            <View style={{ gap: 6 }}>
              <Label style={{ marginBottom: 0 }}>Account type</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {accountTypes.map((option) => (
                  <Button
                    key={option.value}
                    variant={accountType === option.value ? 'primary' : 'outline'}
                    disabled={pending}
                    onPress={() => {
                      setAccountType(option.value);
                      setError('');
                    }}
                    accessibilityLabel={`Account type ${option.label}`}
                    style={{ minWidth: '30%', flexGrow: 1, paddingHorizontal: 8 }}
                  >
                    {option.label}
                  </Button>
                ))}
              </View>
            </View>
            {accountType === 'other' && (
              <View style={{ gap: 6 }}>
                <Label style={{ marginBottom: 0 }}>Custom type · optional</Label>
                <Input
                  accessibilityLabel="Custom account type"
                  autoComplete="off"
                  placeholder="Savings, Investment, Crypto"
                  value={customAccountType}
                  onChangeText={(value) => {
                    setCustomAccountType(value);
                    setError('');
                  }}
                  returnKeyType="next"
                />
              </View>
            )}
            <View style={{ gap: 6 }}>
              <Label style={{ marginBottom: 0 }}>Opening balance ({currency}) · optional</Label>
              <Input
                accessibilityLabel="Opening balance"
                keyboardType="decimal-pad"
                autoComplete="off"
                placeholder="0.00"
                value={openingBalance}
                onChangeText={(value) => {
                  setOpeningBalance(value);
                  setError('');
                }}
                returnKeyType="next"
                onSubmitEditing={goForward}
              />
            </View>
          </View>
        )}
        {step === 2 && (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <Label style={{ marginBottom: 0 }}>Display name</Label>
              <Input
                accessibilityLabel="Display name"
                autoFocus
                autoComplete="name"
                placeholder="Your name"
                value={displayName}
                onChangeText={(value) => {
                  initializedDisplayName.current = true;
                  setDisplayName(value);
                  setError('');
                }}
                editable={!pending}
                returnKeyType={mode === 'shared' ? 'next' : 'done'}
                onSubmitEditing={mode === 'shared' ? undefined : goForward}
              />
            </View>
            {mode === 'shared' && (
              <View style={{ gap: 6 }}>
                <Label style={{ marginBottom: 0 }}>Username · optional</Label>
                <Input
                  accessibilityLabel="Username"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username-new"
                  textContentType="username"
                  placeholder="@yourname"
                  value={username}
                  onChangeText={(value) => {
                    initializedUsername.current = true;
                    setUsername(value);
                    setError('');
                  }}
                  returnKeyType="done"
                  onSubmitEditing={goForward}
                  error={!!usernameIssue}
                  editable={!pending && isConnected}
                />
                <Typography variant="small">
                  {!isConnected
                    ? OFFLINE_USERNAME_COPY
                    : usernameIssue
                      ? usernameProblemText(usernameIssue)
                      : handle
                        ? `You’ll share as @${handle}`
                        : 'Optional. Friends can use your @handle to invite you to groups.'}
                </Typography>
              </View>
            )}
            {(!userId || profileState.loading) && (
              <Typography variant="small" accessibilityLiveRegion="polite">
                Preparing your account…
              </Typography>
            )}
            {!!profileState.error && (
              <>
                <AuthError
                  message={describeSyncError(
                    profileState.error,
                    'Could not load your profile. Try again.',
                  )}
                />
                <Button variant="ghost" onPress={profileState.retry}>
                  Reload profile
                </Button>
              </>
            )}
          </View>
        )}
        <AuthError message={error} />
        <AuthSubmit
          label={
            pending ? 'Saving your setup…' : step === totalSteps - 1 ? 'Enter Finapp' : 'Continue'
          }
          pending={pending}
          disabled={continueDisabled || !canContinue}
          onPress={goForward}
        />
        {step === 1 && (
          <Button variant="ghost" disabled={pending} onPress={skipAccount}>
            Skip for now
          </Button>
        )}
      </AuthScaffold>
      <Modal
        visible={currencyOpen}
        animationType="slide"
        onRequestClose={() => {
          setCurrencyOpen(false);
          setCurrencySearch('');
        }}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: tokens.background }}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ flex: 1 }}
          >
            <View
              style={{
                flex: 1,
                width: '100%',
                maxWidth: 560,
                alignSelf: 'center',
                paddingHorizontal: width < 360 ? 16 : 24,
                paddingTop: 12,
                paddingBottom: 16,
                gap: 16,
              }}
            >
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <Typography accessibilityRole="header" variant="heading" style={{ flex: 1 }}>
                  Country and currency
                </Typography>
                <Button
                  variant="ghost"
                  onPress={() => {
                    setCurrencyOpen(false);
                    setCurrencySearch('');
                  }}
                >
                  Done
                </Button>
              </View>
              <Input
                accessibilityLabel="Search countries and currencies"
                autoFocus
                autoCorrect={false}
                placeholder="Search India, INR, rupee…"
                value={currencySearch}
                onChangeText={setCurrencySearch}
              />
              <ScrollView
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ flex: 1 }}
                contentContainerStyle={{ gap: 6, paddingBottom: 16 }}
              >
                {currencyOptions.map((option) => (
                  <Button
                    key={option}
                    variant={currency === option ? 'primary' : 'ghost'}
                    accessibilityState={{ selected: currency === option }}
                    onPress={() => {
                      setCurrency(option);
                      setCurrencyOpen(false);
                      setCurrencySearch('');
                    }}
                    style={{ justifyContent: 'flex-start', minHeight: 52 }}
                  >
                    {currencyCountries[option]} — {option}
                  </Button>
                ))}
                {currencyOptions.length === 0 && (
                  <Typography variant="small" style={{ paddingVertical: 24, textAlign: 'center' }}>
                    No matching country or currency.
                  </Typography>
                )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}
