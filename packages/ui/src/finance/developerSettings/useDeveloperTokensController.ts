import React from 'react';
import { API_SCOPES, hasScope, type ApiScope } from '@convex/publicApi/scopes';
import {
  DEFAULT_DEVELOPER_SCOPES,
  formatDeveloperError,
  validateTokenInput,
  type CreateDeveloperTokenArgs,
  type TokenExpiryOption,
} from './helpers';

export type DeveloperTokenRecord<TId = string> = {
  id: TId;
  status: string;
};

export type UseDeveloperTokensControllerOptions<
  TToken extends DeveloperTokenRecord<TId>,
  TId = TToken['id'],
> = {
  tokens: readonly TToken[] | undefined;
  limit?: number;
  customExpiryMode?: 'date-string' | 'timestamp';
  defaultCustomAt?: () => number;
  createToken: (args: CreateDeveloperTokenArgs) => Promise<{ token: string }>;
  regenerateToken: (args: { tokenId: TId }) => Promise<{ token: string }>;
  revokeToken: (args: { tokenId: TId }) => Promise<unknown>;
  restrictToken: (args: { tokenId: TId; scopes: ApiScope[] }) => Promise<unknown>;
};

const THIRTY_DAYS_MS = 30 * 86_400_000;

export function useDeveloperTokensController<
  TToken extends DeveloperTokenRecord<TId>,
  TId = TToken['id'],
>({
  tokens,
  limit,
  customExpiryMode = 'date-string',
  defaultCustomAt,
  createToken,
  regenerateToken,
  revokeToken,
  restrictToken,
}: UseDeveloperTokensControllerOptions<TToken, TId>) {
  const [creating, setCreating] = React.useState(false);
  const [name, setName] = React.useState('');
  const [scopes, setScopes] = React.useState<ApiScope[]>(() => [...DEFAULT_DEVELOPER_SCOPES]);
  const [expiry, setExpiry] = React.useState<TokenExpiryOption>('30d');
  const [customDate, setCustomDate] = React.useState('');
  const [customAt, setCustomAt] = React.useState<number>(() =>
    defaultCustomAt ? defaultCustomAt() : Date.now() + THIRTY_DAYS_MS,
  );
  const [revealed, setRevealed] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const submitLock = React.useRef(false);
  const [permissions, setPermissions] = React.useState<{
    tokenId: TId;
    allowed: readonly string[];
    selected: ApiScope[];
  } | null>(null);

  function beginRestriction(tokenId: TId, allowed: readonly string[]) {
    setMessage('');
    setPermissions({
      tokenId,
      allowed,
      selected: API_SCOPES.filter((scope) => hasScope(allowed, scope)),
    });
  }

  async function saveRestriction() {
    if (!permissions?.selected.length || submitLock.current) return;
    submitLock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await restrictToken({ tokenId: permissions.tokenId, scopes: permissions.selected });
      setPermissions(null);
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not update API key permissions'));
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  const active = tokens?.filter((token) => token.status === 'active') ?? [];
  const inactive = tokens?.filter((token) => token.status !== 'active').slice(0, 10) ?? [];

  async function submit(): Promise<boolean> {
    if (submitLock.current) return false;
    const validated = validateTokenInput({
      name,
      scopes,
      expiry,
      customValue: customExpiryMode === 'timestamp' ? customAt : customDate,
    });
    if (!validated.ok) {
      setMessage(validated.error);
      return false;
    }

    submitLock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = await createToken(validated.data);
      setRevealed(result.token);
      setCreating(false);
      setName('');
      setScopes([...DEFAULT_DEVELOPER_SCOPES]);
      setCustomDate('');
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not create the token'));
      return false;
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  async function regenerate(tokenId: TId): Promise<boolean> {
    setMessage('');
    try {
      const result = await regenerateToken({ tokenId });
      setRevealed(result.token);
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not regenerate the token'));
      return false;
    }
  }

  async function revoke(tokenId: TId): Promise<boolean> {
    setMessage('');
    try {
      await revokeToken({ tokenId });
      return true;
    } catch (cause) {
      setMessage(formatDeveloperError(cause, 'Could not revoke the token'));
      return false;
    }
  }

  return {
    creating,
    setCreating,
    name,
    setName,
    scopes,
    setScopes,
    expiry,
    setExpiry,
    customDate,
    setCustomDate,
    customAt,
    setCustomAt,
    revealed,
    clearRevealed: () => setRevealed(null),
    message,
    clearMessage: () => setMessage(''),
    busy,
    limit: limit ?? 25,
    active,
    inactive,
    permissions,
    beginRestriction,
    setSelectedPermissions: (selected: ApiScope[]) =>
      setPermissions((current) => (current ? { ...current, selected } : null)),
    closeRestriction: () => setPermissions(null),
    saveRestriction,
    submit,
    regenerate,
    revoke,
  };
}
