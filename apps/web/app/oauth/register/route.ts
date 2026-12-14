import { createHash } from 'node:crypto';
import { ConvexError } from 'convex/values';
import { api } from '@convex/_generated/api';
import { isTokenEndpointAuthMethod } from '@convex/shared/mcpClients';
import { convexClient } from '@finapp/mcp/oauth';

export const runtime = 'nodejs';

const DEFAULT_RETRY_AFTER_SECONDS = 60;

function clientIp(request: Request): string | null {
  return (
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    null
  );
}

function hashCallerIp(request: Request): string | undefined {
  const ip = clientIp(request);
  if (!ip) return undefined;
  return createHash('sha256').update(ip).digest('hex');
}

function rateLimitRetryAfter(cause: unknown): number | null {
  const data =
    cause instanceof ConvexError
      ? (cause.data as unknown)
      : cause && typeof cause === 'object' && 'data' in cause
        ? (cause as { data?: unknown }).data
        : undefined;
  if (data && typeof data === 'object' && (data as { code?: unknown }).code === 'RATE_LIMITED') {
    const raw = (data as { retryAfterSeconds?: unknown }).retryAfterSeconds;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return Math.max(1, Math.ceil(raw));
    }
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  if (cause instanceof Error && cause.message.includes('RATE_LIMITED')) {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  return null;
}

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim() !== 'application/json') {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
  }
  const reader = request.body?.getReader();
  if (!reader) return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
  const decoder = new TextDecoder();
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > 16_384) {
        await reader.cancel();
        return Response.json({ error: 'invalid_client_metadata' }, { status: 413 });
      }
    }
    text += decoder.decode();
  } catch {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
  }
  if (text.length > 16_384)
    return Response.json({ error: 'invalid_client_metadata' }, { status: 413 });
  let metadata: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
    }
    metadata = parsed as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
  }
  const clientName = typeof metadata.client_name === 'string' ? metadata.client_name : 'MCP client';
  if (
    (metadata.client_name !== undefined && typeof metadata.client_name !== 'string') ||
    !Array.isArray(metadata.redirect_uris) ||
    metadata.redirect_uris.some((uri) => typeof uri !== 'string') ||
    (metadata.token_endpoint_auth_method !== undefined &&
      !isTokenEndpointAuthMethod(metadata.token_endpoint_auth_method)) ||
    (metadata.token_endpoint_auth_method === 'private_key_jwt' &&
      typeof metadata.jwks_uri !== 'string') ||
    (metadata.grant_types !== undefined &&
      (!Array.isArray(metadata.grant_types) ||
        !metadata.grant_types.includes('authorization_code') ||
        metadata.grant_types.some(
          (grant) => grant !== 'authorization_code' && grant !== 'refresh_token',
        ))) ||
    (metadata.response_types !== undefined &&
      (!Array.isArray(metadata.response_types) ||
        !metadata.response_types.includes('code') ||
        metadata.response_types.some((response) => response !== 'code')))
  ) {
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
  }
  try {
    const callerKey = hashCallerIp(request);
    const client = await convexClient().mutation(api.mcpOAuth.registerClient, {
      clientName,
      redirectUris: metadata.redirect_uris,
      ...(isTokenEndpointAuthMethod(metadata.token_endpoint_auth_method)
        ? { tokenEndpointAuthMethod: metadata.token_endpoint_auth_method }
        : {}),
      ...(typeof metadata.jwks_uri === 'string' ? { jwksUri: metadata.jwks_uri } : {}),
      ...(callerKey ? { callerKey } : {}),
    });
    return Response.json(client, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (cause) {
    const retryAfter = rateLimitRetryAfter(cause);
    if (retryAfter !== null) {
      return Response.json(
        {
          error: 'rate_limited',
          error_description: 'Too many client registration requests. Try again later.',
        },
        {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(retryAfter),
          },
        },
      );
    }
    return Response.json({ error: 'invalid_client_metadata' }, { status: 400 });
  }
}
