import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import https from 'node:https';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import {
  CIMD_GLOBAL_BUCKET,
  CIMD_MAX_ACTIVE_CLIENTS,
  CIMD_ORIGIN_BUCKET,
  CIMD_STALE_TTL_MS,
  DCR_GLOBAL_BUCKET,
  DCR_IP_BUCKET,
  DCR_MAX_ACTIVE_CLIENTS,
  DCR_STALE_TTL_MS,
  registerClient,
} from '../../convex/mcpOAuth';
import schema from '../../convex/schema';
import {
  CIMD_CACHE_MS,
  CIMD_MAX_BYTES,
  isCimdClientId,
  JWKS_MAX_BYTES,
  parseCimdDocument,
  readClientCredentials,
  selectCimdAuthMethod,
  validJwksUri,
} from '../../convex/shared/mcpClients';

const modules = import.meta.glob('../../convex/**/*.ts');
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const verifier = 'v'.repeat(43);

const challenge = createHash('sha256').update(verifier).digest('base64url');

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockHttpsRequest(statusCode: number, body: string, headers: Record<string, string> = {}) {
  return vi.spyOn(https, 'request').mockImplementation(((
    _options: unknown,
    callback?: (res: IncomingMessage) => void,
  ) => {
    const req = new EventEmitter() as ClientRequest;
    let reqDestroyed = false;
    req.destroy = (() => {
      reqDestroyed = true;
      return req;
    }) as unknown as ClientRequest['destroy'];
    req.end = (() => {
      queueMicrotask(() => {
        if (reqDestroyed) return;
        const res = new EventEmitter() as IncomingMessage;
        let resDestroyed = false;
        res.statusCode = statusCode;
        res.headers = headers;
        res.complete = true;
        res.destroy = (() => {
          resDestroyed = true;
          return res;
        }) as unknown as IncomingMessage['destroy'];
        callback?.(res);
        if (!resDestroyed && body.length > 0) {
          res.emit('data', Buffer.from(body, 'utf8'));
        }
        if (!resDestroyed) {
          res.emit('end');
        }
      });
      return req;
    }) as unknown as ClientRequest['end'];
    return req;
  }) as unknown as typeof https.request);
}

async function setup() {
  const t = convexTest(schema, modules);
  const subject = 'oauth-clients-owner';
  await t.run((ctx) =>
    ctx.db.insert('users', {
      identityId: subject,
      email: `${subject}@example.com`,
      emailVerificationTime: 1,
      displayName: subject,
    }),
  );
  const owner = t.withIdentity({ subject, email: `${subject}@example.com`, name: subject });
  const authorize = (clientId: string) =>
    owner.mutation(api.mcpOAuth.createAuthorizationCode, {
      clientId,
      redirectUri,
      codeChallenge: challenge,
      scopes: ['finapp:read'],
    });
  return { t, owner, authorize };
}

describe('confidential clients', () => {
  it('DCR client_secret_post: issues a secret once and requires it at the token endpoint', async () => {
    const { t, authorize } = await setup();
    const registration = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Secret client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'client_secret_post',
      callerKey: 'test-secret-client',
    });
    expect(registration).toMatchObject({
      token_endpoint_auth_method: 'client_secret_post',
      client_secret: expect.any(String),
      client_secret_expires_at: 0,
    });
    const code = await authorize(registration.client_id);
    const exchange = {
      code,
      clientId: registration.client_id,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'post' as const,
    };
    await expect(t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, exchange)).rejects.toThrow(
      'INVALID_CLIENT',
    );
    await expect(
      t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
        ...exchange,
        clientSecret: 'wrong',
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    await expect(
      t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
        code,
        clientId: registration.client_id,
        redirectUri,
        codeVerifier: verifier,
        clientSecret: registration.client_secret!,
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    const grant = await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      ...exchange,
      clientSecret: registration.client_secret!,
    });
    await expect(
      t.mutation(internal.mcpOAuth.refreshAccessGrant, {
        refreshToken: grant.refreshToken,
        clientId: registration.client_id,
        clientSecret: registration.client_secret!,
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    const refreshed = await t.mutation(internal.mcpOAuth.refreshAccessGrant, {
      refreshToken: grant.refreshToken,
      clientId: registration.client_id,
      clientSecret: registration.client_secret!,
      authTransport: 'post',
    });
    expect(refreshed.refreshToken).toEqual(expect.any(String));
    expect(grant.refreshToken).toEqual(expect.any(String));
  });

  it('dashboard clients belong to their owner, default to ChatGPT, and delete revokes grants', async () => {
    vi.useFakeTimers();
    const { t, owner, authorize } = await setup();
    const created = await owner.mutation(api.mcpOAuth.createStaticClient, {
      clientName: 'ChatGPT',
    });
    expect(created).toMatchObject({
      tokenEndpointAuthMethod: 'client_secret_basic',
      redirectUris: [redirectUri],
    });
    expect(await owner.query(api.mcpOAuth.listMyClients, {})).toHaveLength(1);
    const code = await authorize(created.clientId);
    const grant = await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code,
      clientId: created.clientId,
      redirectUri,
      codeVerifier: verifier,
      clientSecret: created.clientSecret,
      authTransport: 'basic',
    });
    await owner.mutation(api.mcpOAuth.deleteMyClient, { clientId: created.clientId });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const stored = await t.run((ctx) => ctx.db.get(grant.grantId));
    expect(stored?.revokedAt).toEqual(expect.any(Number));
    expect(await owner.query(api.mcpOAuth.listMyClients, {})).toHaveLength(0);
  });

  it('a public client cannot present a secret', async () => {
    const { t, authorize } = await setup();
    const registration = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Public client',
      redirectUris: [redirectUri],
      callerKey: 'test-public-client',
    });
    const code = await authorize(registration.client_id);
    await expect(
      t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
        code,
        clientId: registration.client_id,
        redirectUri,
        codeVerifier: verifier,
        clientSecret: 'x',
        authTransport: 'none',
      }),
    ).rejects.toThrow('INVALID_CLIENT');
  });
});

describe('refresh tokens', () => {
  it('rotate on use, reject reuse, and stop after revocation', async () => {
    const { t, owner, authorize } = await setup();
    const registration = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Refreshing client',
      redirectUris: [redirectUri],
      callerKey: 'test-refreshing-client',
    });
    const code = await authorize(registration.client_id);
    const first = await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code,
      clientId: registration.client_id,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'none',
    });
    const second = await t.mutation(internal.mcpOAuth.refreshAccessGrant, {
      refreshToken: first.refreshToken,
      clientId: registration.client_id,
      authTransport: 'none',
    });
    expect(second.grantId).toBe(first.grantId);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(
      t.mutation(internal.mcpOAuth.refreshAccessGrant, {
        refreshToken: first.refreshToken,
        clientId: registration.client_id,
        authTransport: 'none',
      }),
    ).rejects.toThrow('INVALID_GRANT');
    await owner.mutation(api.mcpOAuth.revokeGrant, { grantId: second.grantId });
    await expect(
      t.mutation(internal.mcpOAuth.refreshAccessGrant, {
        refreshToken: second.refreshToken,
        clientId: registration.client_id,
        authTransport: 'none',
      }),
    ).rejects.toThrow('INVALID_GRANT');
  });
});

describe('client ID metadata documents', () => {
  const clientId = 'https://chatgpt.com/oauth/client.json';

  it('recognises metadata-document client ids and rejects unsafe ones', () => {
    expect(isCimdClientId(clientId)).toBe(true);
    expect(isCimdClientId('https://chatgpt.com/')).toBe(false);
    expect(isCimdClientId('http://chatgpt.com/oauth/client.json')).toBe(false);
    expect(isCimdClientId('https://127.0.0.1/client.json')).toBe(false);
    expect(isCimdClientId('https://127.0.0.1./client.json')).toBe(false);
    expect(isCimdClientId('https://[::1]/client.json')).toBe(false);
    expect(isCimdClientId('https://localhost/client.json')).toBe(false);
    expect(isCimdClientId('https://localhost./client.json')).toBe(false);
    expect(isCimdClientId('https://sub.localhost./client.json')).toBe(false);
    expect(isCimdClientId('https://service.local/client.json')).toBe(false);
    expect(isCimdClientId('https://service.internal/client.json')).toBe(false);
    expect(isCimdClientId('https://service.internal./client.json')).toBe(false);
    expect(isCimdClientId('https://service.lan/client.json')).toBe(false);
    expect(isCimdClientId('https://service.corp/client.json')).toBe(false);
    expect(isCimdClientId('https://service.home.arpa/client.json')).toBe(false);
    expect(isCimdClientId('https://home.arpa/client.json')).toBe(false);
    expect(isCimdClientId('https://service.intranet/client.json')).toBe(false);
    expect(isCimdClientId('https://service.localdomain/client.json')).toBe(false);
    expect(isCimdClientId('https://chatgpt.com:8443/client.json')).toBe(false);
  });

  it('validates JWKS URIs and rejects private hosts, non-443 ports, and fragments', () => {
    expect(validJwksUri('https://chatgpt.com/oauth/jwks.json')).toBe(true);
    expect(validJwksUri('https://example.com:443/jwks.json')).toBe(true);
    expect(validJwksUri('http://example.com/jwks.json')).toBe(false);
    expect(validJwksUri('https://localhost./jwks.json')).toBe(false);
    expect(validJwksUri('https://sub.localhost./jwks.json')).toBe(false);
    expect(validJwksUri('https://127.0.0.1./jwks.json')).toBe(false);
    expect(validJwksUri('https://service.internal/jwks.json')).toBe(false);
    expect(validJwksUri('https://service.lan/jwks.json')).toBe(false);
    expect(validJwksUri('https://service.corp/jwks.json')).toBe(false);
    expect(validJwksUri('https://service.home.arpa/jwks.json')).toBe(false);
    expect(validJwksUri('https://service.intranet/jwks.json')).toBe(false);
    expect(validJwksUri('https://service.localdomain/jwks.json')).toBe(false);
    expect(validJwksUri('https://example.com:8443/jwks.json')).toBe(false);
    expect(validJwksUri('https://example.com/jwks.json#fragment')).toBe(false);
    expect(validJwksUri('https://user:pass@example.com/jwks.json')).toBe(false);
  });

  it('rejects private, trailing-dot, and non-443 jwksUri values during DCR', async () => {
    const { t } = await setup();
    const unsafeJwksUris = [
      'https://localhost./client.json',
      'https://sub.localhost./jwks.json',
      'https://service.internal/client.json',
      'https://service.lan/jwks.json',
      'https://service.home.arpa/jwks.json',
      'https://example.com:8443/jwks.json',
      'https://example.com/jwks.json#frag',
    ];
    for (const [index, jwksUri] of unsafeJwksUris.entries()) {
      await expect(
        t.mutation(internal.mcpOAuth.registerClient, {
          clientName: 'Unsafe JWKS client',
          redirectUris: [redirectUri],
          tokenEndpointAuthMethod: 'private_key_jwt',
          jwksUri,
          callerKey: `test-unsafe-jwks-${index}`,
        }),
      ).rejects.toThrow('INVALID_CLIENT_METADATA');
    }

    const valid = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Valid JWKS client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://chatgpt.com/oauth/jwks.json',
      callerKey: 'test-valid-jwks',
    });
    expect(valid.jwks_uri).toBe('https://chatgpt.com/oauth/jwks.json');
  });

  it('blocks outbound fetch when a stored private_key_jwt client has an unsafe jwksUri', async () => {
    const { t } = await setup();
    const clientIdHex = 'b'.repeat(64);
    await t.run((ctx) =>
      ctx.db.insert('mcpOAuthClients', {
        clientId: clientIdHex,
        clientName: 'Legacy Unsafe Client',
        redirectUris: [redirectUri],
        createdAt: Date.now(),
        registration: 'dcr',
        tokenEndpointAuthMethod: 'private_key_jwt',
        jwksUri: 'https://localhost.:8443/ssrf-canary-jwks.json',
      }),
    );
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('MCP_ISSUER_URL', 'https://finapp.example');

    await expect(
      t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
        code: 'a'.repeat(64),
        clientId: clientIdHex,
        redirectUri,
        codeVerifier: verifier,
        clientAssertion: 'header.payload.signature',
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('pins validated IPs, rejects redirects, and enforces response size cap when fetching remote JWKS', async () => {
    const { t, authorize } = await setup();
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = await exportJWK(publicKey);
    const jwksBody = JSON.stringify({ keys: [{ ...jwk, kid: 'k1', use: 'sig', alg: 'ES256' }] });
    const registration = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Assertion client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://example.com/oauth/jwks.json',
      callerKey: 'test-assertion-client',
    });
    vi.stubEnv('MCP_ISSUER_URL', 'https://finapp.example');

    const signAssertion = (jti: string) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
        .setIssuer(registration.client_id)
        .setSubject(registration.client_id)
        .setAudience('https://finapp.example/oauth/token')
        .setIssuedAt()
        .setExpirationTime('5m')
        .setJti(jti)
        .sign(privateKey);

    vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);

    // Redirect responses fail closed with INVALID_CLIENT (redirect: error semantics).
    const redirectSpy = mockHttpsRequest(302, '', {
      location: 'https://127.0.0.1/internal',
    });
    const code1 = await authorize(registration.client_id);
    await expect(
      t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
        code: code1,
        clientId: registration.client_id,
        redirectUri,
        codeVerifier: verifier,
        clientAssertion: await signAssertion('jti-redirect'),
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    expect(redirectSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '93.184.216.34',
        family: 4,
        servername: 'example.com',
        method: 'GET',
        agent: false,
        headers: expect.objectContaining({ Host: 'example.com' }),
      }),
      expect.any(Function),
    );
    redirectSpy.mockRestore();

    // Oversized JWKS payload fails closed with INVALID_CLIENT.
    const oversizedSpy = mockHttpsRequest(200, 'x'.repeat(JWKS_MAX_BYTES + 1), {
      'content-type': 'application/json',
    });
    await expect(
      t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
        code: code1,
        clientId: registration.client_id,
        redirectUri,
        codeVerifier: verifier,
        clientAssertion: await signAssertion('jti-oversized'),
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    expect(oversizedSpy).toHaveBeenCalledTimes(1);
    oversizedSpy.mockRestore();

    // Valid JWKS response succeeds with IP pinning and Host/SNI preserved.
    const validSpy = mockHttpsRequest(200, jwksBody, {
      'content-type': 'application/json',
    });
    const grant = await t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
      code: code1,
      clientId: registration.client_id,
      redirectUri,
      codeVerifier: verifier,
      clientAssertion: await signAssertion('jti-valid'),
    });
    expect(grant.refreshToken).toEqual(expect.any(String));
    expect(validSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '93.184.216.34',
        family: 4,
        servername: 'example.com',
        path: '/oauth/jwks.json',
        method: 'GET',
        agent: false,
        headers: expect.objectContaining({ Host: 'example.com' }),
      }),
      expect.any(Function),
    );

    // Refresh token grant also succeeds with IP-pinned JWKS verification.
    const refreshed = await t.action(api.mcpOAuthActions.refreshWithClientAssertion, {
      refreshToken: grant.refreshToken,
      clientId: registration.client_id,
      clientAssertion: await signAssertion('jti-refresh-valid'),
    });
    expect(refreshed.refreshToken).not.toBe(grant.refreshToken);
  });

  it('rejects DNS-resolved private, loopback, link-local, mapped IPv6, mixed dual-stack, and failed DNS lookups in resolveClient without issuing outbound requests', async () => {
    const { t } = await setup();
    const requestSpy = vi.spyOn(https, 'request');

    const blockedDnsResults: Array<Array<{ address: string; family: number }>> = [
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '::1', family: 6 }],
      [{ address: '169.254.169.254', family: 4 }],
      [{ address: 'fe80::1', family: 6 }],
      [{ address: '10.0.0.1', family: 4 }],
      [{ address: '172.16.0.5', family: 4 }],
      [{ address: '192.168.1.10', family: 4 }],
      [{ address: '100.64.0.1', family: 4 }],
      [{ address: '::ffff:127.0.0.1', family: 6 }],
      [{ address: '::ffff:7f00:1', family: 6 }],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ],
      [],
    ];

    for (const records of blockedDnsResults) {
      const lookupSpy = vi.spyOn(dns, 'lookup').mockResolvedValue(records as never);
      await expect(
        t.action(api.mcpOAuthActions.resolveClient, {
          clientId: 'https://private-target.example.test/client.json',
        }),
      ).rejects.toThrow('CLIENT_METADATA_UNAVAILABLE');
      lookupSpy.mockRestore();
    }

    const failingLookup = vi
      .spyOn(dns, 'lookup')
      .mockRejectedValue(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));
    await expect(
      t.action(api.mcpOAuthActions.resolveClient, {
        clientId: 'https://private-target.example.test/client.json',
      }),
    ).rejects.toThrow('CLIENT_METADATA_UNAVAILABLE');
    failingLookup.mockRestore();

    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('rejects DNS-resolved private/loopback/link-local JWKS hosts in exchangeWithClientAssertion and refreshWithClientAssertion without issuing outbound requests', async () => {
    const { t, authorize } = await setup();
    const { privateKey } = await generateKeyPair('ES256');
    const registration = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Private DNS JWKS client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://private-target.example.test/jwks.json',
      callerKey: 'test-private-dns-jwks',
    });
    vi.stubEnv('MCP_ISSUER_URL', 'https://finapp.example');

    const signAssertion = (jti: string) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
        .setIssuer(registration.client_id)
        .setSubject(registration.client_id)
        .setAudience('https://finapp.example/oauth/token')
        .setIssuedAt()
        .setExpirationTime('5m')
        .setJti(jti)
        .sign(privateKey);

    const code = await authorize(registration.client_id);
    const requestSpy = vi.spyOn(https, 'request');

    const blockedDnsResults: Array<Array<{ address: string; family: number }>> = [
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '::1', family: 6 }],
      [{ address: '169.254.169.254', family: 4 }],
      [{ address: '10.1.2.3', family: 4 }],
      [{ address: '::ffff:127.0.0.1', family: 6 }],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '192.168.0.1', family: 4 },
      ],
    ];

    for (let i = 0; i < blockedDnsResults.length; i += 1) {
      const lookupSpy = vi.spyOn(dns, 'lookup').mockResolvedValue(blockedDnsResults[i] as never);
      await expect(
        t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
          code,
          clientId: registration.client_id,
          redirectUri,
          codeVerifier: verifier,
          clientAssertion: await signAssertion(`jti-ex-${i}`),
        }),
      ).rejects.toThrow('INVALID_CLIENT');

      await expect(
        t.action(api.mcpOAuthActions.refreshWithClientAssertion, {
          refreshToken: 'r'.repeat(64),
          clientId: registration.client_id,
          clientAssertion: await signAssertion(`jti-ref-${i}`),
        }),
      ).rejects.toThrow('INVALID_CLIENT');
      lookupSpy.mockRestore();
    }

    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('resolves, pins, and caches public CIMD documents and collapses malformed JSON without leaking body snippets', async () => {
    const { t } = await setup();
    const lookupSpy = vi
      .spyOn(dns, 'lookup')
      .mockResolvedValue([{ address: '104.18.32.47', family: 4 }] as never);

    // Malformed JSON collapses to INVALID_CLIENT_METADATA without leaking response content.
    const badJsonSpy = mockHttpsRequest(200, '<html>INTERNAL_SECRET_BANNER</html>');
    await expect(t.action(api.mcpOAuthActions.resolveClient, { clientId })).rejects.toSatisfy(
      (error: unknown) => {
        const err = error as Error;
        return (
          err instanceof Error &&
          err.message === 'INVALID_CLIENT_METADATA' &&
          !String(err.cause ?? '').includes('INTERNAL_SECRET_BANNER')
        );
      },
    );
    badJsonSpy.mockRestore();

    // Oversized CIMD response collapses to INVALID_CLIENT_METADATA.
    const tooLargeSpy = mockHttpsRequest(200, 'a'.repeat(CIMD_MAX_BYTES + 1));
    await expect(t.action(api.mcpOAuthActions.resolveClient, { clientId })).rejects.toThrow(
      'INVALID_CLIENT_METADATA',
    );
    tooLargeSpy.mockRestore();

    // Redirect on CIMD fails closed with CLIENT_METADATA_UNAVAILABLE.
    const redirectSpy = mockHttpsRequest(302, '', { location: 'https://127.0.0.1/client.json' });
    await expect(t.action(api.mcpOAuthActions.resolveClient, { clientId })).rejects.toThrow(
      'CLIENT_METADATA_UNAVAILABLE',
    );
    redirectSpy.mockRestore();

    // Valid public CIMD document resolves, pins IP/SNI/Host, and caches.
    const validDoc = JSON.stringify({
      client_id: clientId,
      client_name: 'ChatGPT',
      redirect_uris: [redirectUri],
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      token_endpoint_auth_method: 'private_key_jwt',
    });
    const validSpy = mockHttpsRequest(200, validDoc, { 'content-type': 'application/json' });
    const resolved = await t.action(api.mcpOAuthActions.resolveClient, { clientId });
    expect(resolved).toEqual({
      clientId,
      clientName: 'ChatGPT',
      redirectUris: [redirectUri],
    });
    expect(validSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '104.18.32.47',
        family: 4,
        servername: 'chatgpt.com',
        path: '/oauth/client.json',
        method: 'GET',
        agent: false,
        headers: { Host: 'chatgpt.com', Accept: 'application/json' },
      }),
      expect.any(Function),
    );

    // Subsequent resolveClient hits the cache without another DNS or HTTPS call.
    const lookupCallsBefore = lookupSpy.mock.calls.length;
    const cached = await t.action(api.mcpOAuthActions.resolveClient, { clientId });
    expect(cached).toMatchObject({ clientId, clientName: 'ChatGPT', redirectUris: [redirectUri] });
    expect(validSpy).toHaveBeenCalledTimes(1);
    expect(lookupSpy).toHaveBeenCalledTimes(lookupCallsBefore);
  });

  it('picks the auth method from the intersection, preferring the singular choice', () => {
    expect(
      selectCimdAuthMethod({
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
        token_endpoint_auth_method: 'private_key_jwt',
      }),
    ).toBe('private_key_jwt');
    expect(
      selectCimdAuthMethod({
        token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
        token_endpoint_auth_method: 'none',
      }),
    ).toBe('none');
    expect(selectCimdAuthMethod({ token_endpoint_auth_methods_supported: ['none'] })).toBe('none');
    expect(selectCimdAuthMethod({ token_endpoint_auth_method: 'client_secret_basic' })).toBeNull();
  });

  it('validates the document and defaults the JWKS to the document origin', () => {
    const parsed = parseCimdDocument(clientId, {
      client_id: clientId,
      client_name: 'ChatGPT',
      redirect_uris: [redirectUri],
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      token_endpoint_auth_method: 'private_key_jwt',
    });
    expect(parsed).toEqual({
      clientName: 'ChatGPT',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://chatgpt.com/oauth/jwks.json',
    });
    expect(() =>
      parseCimdDocument(clientId, {
        client_id: 'https://evil.example/c.json',
        redirect_uris: [redirectUri],
      }),
    ).toThrow('CLIENT_ID_MISMATCH');
    expect(() =>
      parseCimdDocument(clientId, { client_id: clientId, redirect_uris: ['javascript:alert(1)'] }),
    ).toThrow('INVALID_REDIRECT_URI');
  });

  it('stores a metadata client that can authorize; a private_key_jwt client cannot skip its assertion', async () => {
    const { t, authorize } = await setup();
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId,
      clientName: 'ChatGPT',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://chatgpt.com/oauth/jwks.json',
    });
    expect(await t.query(api.mcpOAuth.client, { clientId })).toMatchObject({
      registration: 'cimd',
      redirectUris: [redirectUri],
    });
    const code = await authorize(clientId);
    await expect(
      t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
        code,
        clientId,
        redirectUri,
        codeVerifier: verifier,
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    const grant = await t.mutation(internal.mcpOAuth.exchangeAuthorizationCodeWithAssertion, {
      code,
      clientId,
      redirectUri,
      codeVerifier: verifier,
      assertionJti: 'jti-1',
      assertionExpiresAt: Date.now() + 60_000,
    });
    expect(grant.refreshToken).toEqual(expect.any(String));
    // A replayed assertion (same jti) is refused.
    await expect(
      t.mutation(internal.mcpOAuth.refreshAccessGrantWithAssertion, {
        refreshToken: grant.refreshToken,
        clientId,
        assertionJti: 'jti-1',
        assertionExpiresAt: Date.now() + 60_000,
      }),
    ).rejects.toThrow('INVALID_CLIENT');
  });
});

describe('token request client credentials', () => {
  it('reads Basic, post and assertion credentials and refuses mixing them', () => {
    const basic = `Basic ${btoa('client%20one:se%3Acret')}`;
    expect(readClientCredentials(basic, new URLSearchParams())).toEqual({
      clientId: 'client one',
      clientSecret: 'se:cret',
      via: 'basic',
    });
    expect(
      readClientCredentials(null, new URLSearchParams({ client_id: 'a', client_secret: 'b' })),
    ).toEqual({ clientId: 'a', clientSecret: 'b', via: 'post' });
    expect(
      readClientCredentials(
        null,
        new URLSearchParams({
          client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          client_assertion: 'x.y.z',
        }),
      ),
    ).toEqual({ clientId: null, clientAssertion: 'x.y.z', via: 'assertion' });
    expect(readClientCredentials(basic, new URLSearchParams({ client_secret: 'b' }))).toEqual({
      error: 'invalid_request',
    });
  });
});

describe('DCR rate limiting, caps, and pruning', () => {
  it('marks registerClient as internal-only and rejects empty or whitespace callerKey', async () => {
    expect((registerClient as { isInternal?: boolean }).isInternal).toBe(true);
    expect((registerClient as { isPublic?: boolean }).isPublic).toBeUndefined();

    const { t } = await setup();
    for (const badKey of ['', '   ', '\t\n']) {
      await expect(
        t.mutation(internal.mcpOAuth.registerClient, {
          clientName: 'missing-caller-key',
          redirectUris: [redirectUri],
          callerKey: badKey,
        }),
      ).rejects.toThrow('INVALID_CALLER_KEY');
    }
    const stored = await t.run((ctx) => ctx.db.query('mcpOAuthClients').collect());
    expect(stored).toHaveLength(0);
  });

  it('rejects burst registerClient calls across distinct callers with RATE_LIMITED at the global cap', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const { t } = await setup();

    let succeeded = 0;
    let rateLimited = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        await t.mutation(internal.mcpOAuth.registerClient, {
          clientName: `probe-client-${i}`,
          redirectUris: ['https://example.test/cb'],
          callerKey: `caller-${i}`,
        });
        succeeded += 1;
      } catch (cause) {
        expect(String(cause)).toContain('RATE_LIMITED');
        rateLimited = true;
        break;
      }
    }

    expect(rateLimited).toBe(true);
    expect(succeeded).toBe(DCR_GLOBAL_BUCKET.capacity);
    expect(succeeded).toBeLessThan(60);
    const stored = await t.run((ctx) => ctx.db.query('mcpOAuthClients').collect());
    expect(stored).toHaveLength(DCR_GLOBAL_BUCKET.capacity);
  });

  it('enforces per-caller-IP limits while allowing legitimate registrations from other IPs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const { t } = await setup();
    const ipA = createHash('sha256').update('203.0.113.10').digest('hex');
    const ipB = createHash('sha256').update('203.0.113.20').digest('hex');

    for (let i = 0; i < DCR_IP_BUCKET.capacity; i += 1) {
      const reg = await t.mutation(internal.mcpOAuth.registerClient, {
        clientName: `ip-a-${i}`,
        redirectUris: [redirectUri],
        callerKey: ipA,
      });
      expect(reg.client_id).toEqual(expect.any(String));
    }

    await expect(
      t.mutation(internal.mcpOAuth.registerClient, {
        clientName: 'ip-a-over-limit',
        redirectUris: [redirectUri],
        callerKey: ipA,
      }),
    ).rejects.toThrow('RATE_LIMITED');

    // A different caller IP can still register legitimately.
    const fromIpB = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'ip-b-legitimate',
      redirectUris: [redirectUri],
      callerKey: ipB,
    });
    expect(fromIpB.client_name).toBe('ip-b-legitimate');
  });

  it('evicts the oldest unused DCR client at cap while preserving active grants and codes', async () => {
    const { t, authorize } = await setup();
    const baseNow = Date.now() - 10_000;
    const activeGrantClientId = '0'.repeat(64);
    const activeCodeClientId = '1'.padStart(64, '0');
    const oldestUnusedClientId = '2'.padStart(64, '0');

    await t.run(async (ctx) => {
      for (let i = 0; i < DCR_MAX_ACTIVE_CLIENTS; i += 1) {
        await ctx.db.insert('mcpOAuthClients', {
          clientId: i.toString(16).padStart(64, '0'),
          clientName: `existing-dcr-${i}`,
          redirectUris: [redirectUri],
          createdAt: baseNow + i,
          registration: 'dcr',
        });
      }
    });

    // Make the first row active via a grant, and the second row active via an unexpired code.
    const grantCode = await authorize(activeGrantClientId);
    await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code: grantCode,
      clientId: activeGrantClientId,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'none',
    });
    await authorize(activeCodeClientId);

    // Invalid metadata must fail before evicting any row.
    await expect(
      t.mutation(internal.mcpOAuth.registerClient, {
        clientName: '   ',
        redirectUris: [redirectUri],
        callerKey: 'bad-metadata-caller',
      }),
    ).rejects.toThrow('INVALID_CLIENT_METADATA');
    const stillPresent = await t.run((ctx) =>
      ctx.db
        .query('mcpOAuthClients')
        .withIndex('by_client_id', (index) => index.eq('clientId', oldestUnusedClientId))
        .unique(),
    );
    expect(stillPresent).not.toBeNull();

    // A legitimate caller succeeds by evicting the oldest unused row (index 2).
    const registered = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'legitimate-at-cap',
      redirectUris: [redirectUri],
      callerKey: 'legitimate-caller',
    });
    expect(registered.client_name).toBe('legitimate-at-cap');

    const remainingIds = await t.run(async (ctx) =>
      (await ctx.db.query('mcpOAuthClients').collect()).map((c) => c.clientId),
    );
    expect(remainingIds).toHaveLength(DCR_MAX_ACTIVE_CLIENTS);
    expect(remainingIds).toContain(activeGrantClientId);
    expect(remainingIds).toContain(activeCodeClientId);
    expect(remainingIds).not.toContain(oldestUnusedClientId);
    expect(remainingIds).toContain(registered.client_id);
  });

  it('fails closed with RATE_LIMITED when all DCR clients at cap have active grants or codes', async () => {
    const { t } = await setup();
    const now = Date.now();
    await t.run(async (ctx) => {
      const user = await ctx.db.query('users').first();
      if (!user) throw new Error('expected user');
      for (let i = 0; i < DCR_MAX_ACTIVE_CLIENTS; i += 1) {
        const clientId = i.toString(16).padStart(64, '0');
        await ctx.db.insert('mcpOAuthClients', {
          clientId,
          clientName: `active-dcr-${i}`,
          redirectUris: [redirectUri],
          createdAt: now + i,
          registration: 'dcr',
        });
        if (i % 2 === 0) {
          await ctx.db.insert('mcpOAuthGrants', {
            clientId,
            userId: user._id,
            scopes: ['finapp:read'],
            createdAt: now,
          });
        } else {
          await ctx.db.insert('mcpOAuthCodes', {
            codeHash: i.toString(16).padStart(64, 'a'),
            clientId,
            userId: user._id,
            redirectUri,
            codeChallenge: challenge,
            scopes: ['finapp:read'],
            expiresAt: now + 60_000,
            createdAt: now,
          });
        }
      }
    });

    await expect(
      t.mutation(internal.mcpOAuth.registerClient, {
        clientName: 'over-cap-client',
        redirectUris: [redirectUri],
        callerKey: 'clean-caller-at-active-cap',
      }),
    ).rejects.toThrow('RATE_LIMITED');

    const remaining = await t.run((ctx) => ctx.db.query('mcpOAuthClients').collect());
    expect(remaining).toHaveLength(DCR_MAX_ACTIVE_CLIENTS);
  });

  it('prunes stale unused DCR and CIMD clients while preserving active grants, active codes, recent refreshes, recent clients, and static clients', async () => {
    vi.useFakeTimers();
    const baseTime = new Date('2026-06-01T00:00:00Z').getTime();
    vi.setSystemTime(baseTime);
    const { t, owner, authorize } = await setup();

    // 1. Stale unused DCR client -> should be pruned
    const staleUnused = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Stale unused DCR',
      redirectUris: [redirectUri],
      callerKey: 'prune-caller-1',
    });
    // 2. Stale DCR client with an unrevoked grant -> must NOT be pruned
    const staleWithGrant = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Stale active-grant DCR',
      redirectUris: [redirectUri],
      callerKey: 'prune-caller-2',
    });
    const grantCode = await authorize(staleWithGrant.client_id);
    await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code: grantCode,
      clientId: staleWithGrant.client_id,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'none',
    });
    // 3. Stale DCR client with only a revoked grant -> should be pruned
    const staleRevoked = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Stale revoked-grant DCR',
      redirectUris: [redirectUri],
      callerKey: 'prune-caller-3',
    });
    const revokedCode = await authorize(staleRevoked.client_id);
    const revokedGrant = await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code: revokedCode,
      clientId: staleRevoked.client_id,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'none',
    });
    await owner.mutation(api.mcpOAuth.revokeGrant, { grantId: revokedGrant.grantId });
    // 4. Stale DCR client with an active authorization code -> must NOT be pruned
    const staleWithActiveCode = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Stale active-code DCR',
      redirectUris: [redirectUri],
      callerKey: 'prune-caller-4',
    });
    // 5. Stale static client -> must NOT be pruned
    const staticClient = await owner.mutation(api.mcpOAuth.createStaticClient, {
      clientName: 'Owner static client',
    });
    // 6. Stale unused CIMD client -> should be pruned
    const staleUnusedCimdId = 'https://stale-unused.example/oauth/client.json';
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: staleUnusedCimdId,
      clientName: 'Stale unused CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });
    // 7. Stale CIMD client with an active grant -> must NOT be pruned
    const staleGrantCimdId = 'https://chatgpt.com/oauth/active-grant.json';
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: staleGrantCimdId,
      clientName: 'ChatGPT Active Grant CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });
    const cimdGrantCode = await authorize(staleGrantCimdId);
    await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code: cimdGrantCode,
      clientId: staleGrantCimdId,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'none',
    });
    // 8. Stale CIMD client with an active code -> must NOT be pruned
    const staleCodeCimdId = 'https://chatgpt.com/oauth/active-code.json';
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: staleCodeCimdId,
      clientName: 'ChatGPT Active Code CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });
    // 9. Stale-created CIMD client refreshed recently -> must NOT be pruned
    const refreshedCimdId = 'https://chatgpt.com/oauth/refreshed.json';
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: refreshedCimdId,
      clientName: 'ChatGPT Refreshed CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });

    // Advance past stale TTL
    vi.setSystemTime(baseTime + Math.max(DCR_STALE_TTL_MS, CIMD_STALE_TTL_MS) + 60_000);

    // Issue fresh (unexpired, unconsumed) authorization codes and refresh metadata
    await authorize(staleWithActiveCode.client_id);
    await authorize(staleCodeCimdId);
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: refreshedCimdId,
      clientName: 'ChatGPT Refreshed CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });

    // 10. Recent unused DCR and CIMD clients -> must NOT be pruned
    const recentUnused = await t.mutation(internal.mcpOAuth.registerClient, {
      clientName: 'Recent unused DCR',
      redirectUris: [redirectUri],
      callerKey: 'prune-caller-5',
    });
    const recentUnusedCimdId = 'https://recent.example/oauth/client.json';
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: recentUnusedCimdId,
      clientName: 'Recent unused CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });

    const result = await t.mutation(internal.mcpOAuth.pruneStaleDcrClients, {});
    expect(result.deleted).toBe(2);
    expect(result.skipped).toBe(2);
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));

    const remainingIds = await t.run(async (ctx) =>
      (await ctx.db.query('mcpOAuthClients').collect()).map((c) => c.clientId),
    );
    expect(remainingIds).not.toContain(staleUnused.client_id);
    expect(remainingIds).not.toContain(staleRevoked.client_id);
    expect(remainingIds).not.toContain(staleUnusedCimdId);
    expect(remainingIds).toContain(staleWithGrant.client_id);
    expect(remainingIds).toContain(staleWithActiveCode.client_id);
    expect(remainingIds).toContain(recentUnused.client_id);
    expect(remainingIds).toContain(staticClient.clientId);
    expect(remainingIds).toContain(staleGrantCimdId);
    expect(remainingIds).toContain(staleCodeCimdId);
    expect(remainingIds).toContain(refreshedCimdId);
    expect(remainingIds).toContain(recentUnusedCimdId);
  });

  it('rate-limits burst resolveClient fetches per origin without issuing extra outbound requests while allowing other origins', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const { t } = await setup();
    vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '104.18.32.47', family: 4 }] as never);

    const requestSpy = vi.spyOn(https, 'request').mockImplementation(((
      options: { servername?: string; path?: string },
      callback?: (res: IncomingMessage) => void,
    ) => {
      const req = new EventEmitter() as ClientRequest;
      req.destroy = (() => req) as unknown as ClientRequest['destroy'];
      req.end = (() => {
        queueMicrotask(() => {
          const res = new EventEmitter() as IncomingMessage;
          res.statusCode = 200;
          res.headers = { 'content-type': 'application/json' };
          res.complete = true;
          res.destroy = (() => res) as unknown as IncomingMessage['destroy'];
          callback?.(res);
          const url = `https://${options.servername ?? 'cimd-probe.example'}${options.path ?? '/client.json'}`;
          res.emit(
            'data',
            Buffer.from(
              JSON.stringify({
                client_id: url,
                client_name: 'Probe Client',
                redirect_uris: [redirectUri],
                token_endpoint_auth_method: 'none',
              }),
            ),
          );
          res.emit('end');
        });
        return req;
      }) as unknown as ClientRequest['end'];
      return req;
    }) as unknown as typeof https.request);

    let succeeded = 0;
    let rateLimited = false;
    for (let i = 0; i < 60; i += 1) {
      const url = `https://cimd-probe.example/clients/burst-${i}.json`;
      try {
        await t.action(api.mcpOAuthActions.resolveClient, { clientId: url });
        succeeded += 1;
      } catch (cause) {
        expect(String(cause)).toContain('RATE_LIMITED');
        rateLimited = true;
        break;
      }
    }

    expect(rateLimited).toBe(true);
    expect(succeeded).toBe(CIMD_ORIGIN_BUCKET.capacity);
    expect(requestSpy).toHaveBeenCalledTimes(CIMD_ORIGIN_BUCKET.capacity);

    // Fresh cached CIMD records return without spending fetch tokens even when the origin bucket is empty.
    const cached = await t.action(api.mcpOAuthActions.resolveClient, {
      clientId: 'https://cimd-probe.example/clients/burst-0.json',
    });
    expect(cached?.clientName).toBe('Probe Client');
    expect(requestSpy).toHaveBeenCalledTimes(CIMD_ORIGIN_BUCKET.capacity);

    // A different origin can still resolve legitimately.
    const otherOrigin = await t.action(api.mcpOAuthActions.resolveClient, {
      clientId: 'https://other-origin.example/oauth/client.json',
    });
    expect(otherOrigin?.clientName).toBe('Probe Client');
    expect(requestSpy).toHaveBeenCalledTimes(CIMD_ORIGIN_BUCKET.capacity + 1);
  });

  it('rate-limits burst resolveClient fetches across distinct origins at the global cap', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const { t } = await setup();
    vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '104.18.32.47', family: 4 }] as never);

    const requestSpy = vi.spyOn(https, 'request').mockImplementation(((
      options: { servername?: string; path?: string },
      callback?: (res: IncomingMessage) => void,
    ) => {
      const req = new EventEmitter() as ClientRequest;
      req.destroy = (() => req) as unknown as ClientRequest['destroy'];
      req.end = (() => {
        queueMicrotask(() => {
          const res = new EventEmitter() as IncomingMessage;
          res.statusCode = 200;
          res.headers = { 'content-type': 'application/json' };
          res.complete = true;
          res.destroy = (() => res) as unknown as IncomingMessage['destroy'];
          callback?.(res);
          const url = `https://${options.servername ?? 'origin.example'}${options.path ?? '/client.json'}`;
          res.emit(
            'data',
            Buffer.from(
              JSON.stringify({
                client_id: url,
                client_name: 'Global Probe',
                redirect_uris: [redirectUri],
                token_endpoint_auth_method: 'none',
              }),
            ),
          );
          res.emit('end');
        });
        return req;
      }) as unknown as ClientRequest['end'];
      return req;
    }) as unknown as typeof https.request);

    let succeeded = 0;
    let rateLimited = false;
    for (let i = 0; i < 60; i += 1) {
      const url = `https://origin-${i}.example/oauth/client.json`;
      try {
        await t.action(api.mcpOAuthActions.resolveClient, { clientId: url });
        succeeded += 1;
      } catch (cause) {
        expect(String(cause)).toContain('RATE_LIMITED');
        rateLimited = true;
        break;
      }
    }

    expect(rateLimited).toBe(true);
    expect(succeeded).toBe(CIMD_GLOBAL_BUCKET.capacity);
    expect(requestSpy).toHaveBeenCalledTimes(CIMD_GLOBAL_BUCKET.capacity);

    // Even when the global bucket is empty, a fresh cached CIMD entry still resolves.
    const cached = await t.action(api.mcpOAuthActions.resolveClient, {
      clientId: 'https://origin-0.example/oauth/client.json',
    });
    expect(cached?.clientName).toBe('Global Probe');
    expect(requestSpy).toHaveBeenCalledTimes(CIMD_GLOBAL_BUCKET.capacity);

    // Once the cache expires and the global bucket is still empty, refresh is rate-limited.
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z').getTime() + CIMD_CACHE_MS + 1);
    // Refill global tokens only if enough time passed; verify bucket refills after TTL.
    const refreshed = await t.action(api.mcpOAuthActions.resolveClient, {
      clientId: 'https://origin-0.example/oauth/client.json',
    });
    expect(refreshed?.clientName).toBe('Global Probe');
    expect(requestSpy).toHaveBeenCalledTimes(CIMD_GLOBAL_BUCKET.capacity + 1);
  });

  it('evicts the oldest unused CIMD client at cap while preserving active grants, active codes, and in-place refreshes', async () => {
    const { t, authorize } = await setup();
    const baseNow = Date.now() - 10_000;
    const activeGrantCimdId = 'https://cimd-cap.example/clients/0.json';
    const activeCodeCimdId = 'https://cimd-cap.example/clients/1.json';
    const oldestUnusedCimdId = 'https://cimd-cap.example/clients/2.json';

    await t.run(async (ctx) => {
      for (let i = 0; i < CIMD_MAX_ACTIVE_CLIENTS; i += 1) {
        await ctx.db.insert('mcpOAuthClients', {
          clientId: `https://cimd-cap.example/clients/${i}.json`,
          clientName: `existing-cimd-${i}`,
          redirectUris: [redirectUri],
          createdAt: baseNow + i,
          metadataFetchedAt: baseNow + i,
          registration: 'cimd',
          tokenEndpointAuthMethod: 'none',
        });
      }
    });

    // Make row 0 active via a grant and row 1 active via an unexpired code.
    const grantCode = await authorize(activeGrantCimdId);
    await t.mutation(internal.mcpOAuth.exchangeAuthorizationCode, {
      code: grantCode,
      clientId: activeGrantCimdId,
      redirectUri,
      codeVerifier: verifier,
      authTransport: 'none',
    });
    await authorize(activeCodeCimdId);

    // Refreshing an existing CIMD row at cap succeeds in place without evicting any row.
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: activeGrantCimdId,
      clientName: 'Refreshed Active CIMD',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });
    const stillPresent = await t.run((ctx) =>
      ctx.db
        .query('mcpOAuthClients')
        .withIndex('by_client_id', (index) => index.eq('clientId', oldestUnusedCimdId))
        .unique(),
    );
    expect(stillPresent).not.toBeNull();

    // Inserting a new CIMD client at cap evicts the oldest unused row (index 2).
    const overCapCimdId = 'https://cimd-cap.example/clients/over-cap-501.json';
    await t.mutation(internal.mcpOAuth.upsertMetadataClient, {
      clientId: overCapCimdId,
      clientName: 'Legitimate CIMD at cap',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'none',
    });

    const remainingIds = await t.run(async (ctx) =>
      (await ctx.db.query('mcpOAuthClients').collect()).map((c) => c.clientId),
    );
    expect(remainingIds).toHaveLength(CIMD_MAX_ACTIVE_CLIENTS);
    expect(remainingIds).toContain(activeGrantCimdId);
    expect(remainingIds).toContain(activeCodeCimdId);
    expect(remainingIds).not.toContain(oldestUnusedCimdId);
    expect(remainingIds).toContain(overCapCimdId);
  });

  it('fails closed with RATE_LIMITED when all CIMD clients at cap have active grants or codes', async () => {
    const { t } = await setup();
    const now = Date.now();
    await t.run(async (ctx) => {
      const user = await ctx.db.query('users').first();
      if (!user) throw new Error('expected user');
      for (let i = 0; i < CIMD_MAX_ACTIVE_CLIENTS; i += 1) {
        const cimdId = `https://cimd-active-cap.example/clients/${i}.json`;
        await ctx.db.insert('mcpOAuthClients', {
          clientId: cimdId,
          clientName: `active-cimd-${i}`,
          redirectUris: [redirectUri],
          createdAt: now + i,
          metadataFetchedAt: now + i,
          registration: 'cimd',
          tokenEndpointAuthMethod: 'none',
        });
        if (i % 2 === 0) {
          await ctx.db.insert('mcpOAuthGrants', {
            clientId: cimdId,
            userId: user._id,
            scopes: ['finapp:read'],
            createdAt: now,
          });
        } else {
          await ctx.db.insert('mcpOAuthCodes', {
            codeHash: i.toString(16).padStart(64, 'b'),
            clientId: cimdId,
            userId: user._id,
            redirectUri,
            codeChallenge: challenge,
            scopes: ['finapp:read'],
            expiresAt: now + 60_000,
            createdAt: now,
          });
        }
      }
    });

    await expect(
      t.mutation(internal.mcpOAuth.upsertMetadataClient, {
        clientId: 'https://cimd-active-cap.example/clients/over-cap.json',
        clientName: 'Over-cap CIMD',
        redirectUris: [redirectUri],
        tokenEndpointAuthMethod: 'none',
      }),
    ).rejects.toThrow('RATE_LIMITED');

    const remaining = await t.run((ctx) => ctx.db.query('mcpOAuthClients').collect());
    expect(remaining).toHaveLength(CIMD_MAX_ACTIVE_CLIENTS);
  });
});
