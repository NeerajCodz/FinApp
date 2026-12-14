import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import {
  CIMD_MAX_BYTES,
  isCimdClientId,
  isPublicIpAddress,
  JWKS_MAX_BYTES,
  parseCimdDocument,
  readClientCredentials,
  selectCimdAuthMethod,
  validJwksUri,
} from '../../convex/shared/mcpClients';

const { dnsLookupMock, httpsRequestMock } = vi.hoisted(() => ({
  dnsLookupMock: vi.fn(),
  httpsRequestMock: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({
  lookup: dnsLookupMock,
}));

vi.mock('node:https', () => ({
  default: { request: httpsRequestMock },
  request: httpsRequestMock,
}));

function mockHttpsResponse(response: {
  statusCode: number;
  body: string;
  headers?: Record<string, string>;
}) {
  httpsRequestMock.mockImplementationOnce(
    (_options: RequestOptions, callback: (res: IncomingMessage) => void) => {
      const req = new EventEmitter() as ClientRequest;
      req.end = (() => {
        queueMicrotask(() => {
          const res = new EventEmitter() as IncomingMessage;
          res.statusCode = response.statusCode;
          res.headers = response.headers ?? {};
          res.destroy = (() => res) as IncomingMessage['destroy'];
          callback(res);
          if (response.body.length > 0) {
            res.emit('data', Buffer.from(response.body, 'utf8'));
          }
          res.emit('end');
        });
        return req;
      }) as ClientRequest['end'];
      req.destroy = (() => req) as ClientRequest['destroy'];
      return req;
    },
  );
}

const modules = import.meta.glob('../../convex/**/*.ts');
const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const verifier = 'v'.repeat(43);

const challenge = createHash('sha256').update(verifier).digest('base64url');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  dnsLookupMock.mockReset();
  httpsRequestMock.mockReset();
});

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
    const registration = await t.mutation(api.mcpOAuth.registerClient, {
      clientName: 'Secret client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'client_secret_post',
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
    const registration = await t.mutation(api.mcpOAuth.registerClient, {
      clientName: 'Public client',
      redirectUris: [redirectUri],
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
    const registration = await t.mutation(api.mcpOAuth.registerClient, {
      clientName: 'Refreshing client',
      redirectUris: [redirectUri],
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
    for (const jwksUri of unsafeJwksUris) {
      await expect(
        t.mutation(api.mcpOAuth.registerClient, {
          clientName: 'Unsafe JWKS client',
          redirectUris: [redirectUri],
          tokenEndpointAuthMethod: 'private_key_jwt',
          jwksUri,
        }),
      ).rejects.toThrow('INVALID_CLIENT_METADATA');
    }

    const valid = await t.mutation(api.mcpOAuth.registerClient, {
      clientName: 'Valid JWKS client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://chatgpt.com/oauth/jwks.json',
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

  it('enforces no redirects, IP pinning, and response size cap when fetching remote JWKS', async () => {
    const { t, authorize } = await setup();
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = await exportJWK(publicKey);
    const jwksBody = JSON.stringify({ keys: [{ ...jwk, kid: 'k1', use: 'sig', alg: 'ES256' }] });
    const registration = await t.mutation(api.mcpOAuth.registerClient, {
      clientName: 'Assertion client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: 'https://example.com/oauth/jwks.json',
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

    dnsLookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

    // 3xx redirect fails closed with INVALID_CLIENT without following Location.
    mockHttpsResponse({
      statusCode: 302,
      body: '',
      headers: { location: 'https://127.0.0.1/jwks.json' },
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
    expect(httpsRequestMock).toHaveBeenCalledTimes(1);

    // Oversized JWKS payload fails closed with INVALID_CLIENT.
    mockHttpsResponse({
      statusCode: 200,
      body: 'x'.repeat(JWKS_MAX_BYTES + 1),
      headers: { 'content-type': 'application/json' },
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

    // Valid JWKS response succeeds and pins the validated IP, SNI, Host, and port 443.
    mockHttpsResponse({
      statusCode: 200,
      body: jwksBody,
      headers: { 'content-type': 'application/json' },
    });
    const grant = await t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
      code: code1,
      clientId: registration.client_id,
      redirectUri,
      codeVerifier: verifier,
      clientAssertion: await signAssertion('jti-valid'),
    });
    expect(grant.refreshToken).toEqual(expect.any(String));

    const lastRequestOptions = httpsRequestMock.mock.calls.at(-1)?.[0] as RequestOptions & {
      servername?: string;
    };
    expect(lastRequestOptions).toMatchObject({
      protocol: 'https:',
      hostname: 'example.com',
      port: 443,
      path: '/oauth/jwks.json',
      method: 'GET',
      servername: 'example.com',
      agent: false,
      headers: expect.objectContaining({ Host: 'example.com' }),
    });
    expect(typeof lastRequestOptions.lookup).toBe('function');

    // Verify custom lookup returns only the pinned IP for both single and { all: true } calls.
    const singleResult = await new Promise<{ address: string; family: number }>((resolve) => {
      (lastRequestOptions.lookup as any)(
        'example.com',
        {},
        (_err: null, address: string, family: number) => resolve({ address, family }),
      );
    });
    expect(singleResult).toEqual({ address: '93.184.216.34', family: 4 });

    const allResult = await new Promise<Array<{ address: string; family: number }>>((resolve) => {
      (lastRequestOptions.lookup as any)(
        'example.com',
        { all: true },
        (_err: null, addresses: Array<{ address: string; family: number }>) => resolve(addresses),
      );
    });
    expect(allResult).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('classifies public vs non-public IPv4 and IPv6 addresses accurately', () => {
    expect(isPublicIpAddress('93.184.216.34')).toBe(true);
    expect(isPublicIpAddress('1.1.1.1')).toBe(true);
    expect(isPublicIpAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(true);

    const blockedIps = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '192.0.2.1',
      '192.168.1.1',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      '0:0:0:0:0:0:0:1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'fe80::1%eth0',
      'ff02::1',
      '64:ff9b::127.0.0.1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '0:0:0:0:0:ffff:a9fe:a9fe',
      'not-an-ip',
      '',
    ];
    for (const ip of blockedIps) {
      expect(isPublicIpAddress(ip), `expected ${ip} to be blocked`).toBe(false);
    }
  });

  it('rejects private/loopback/link-local DNS resolutions without opening outbound connections', async () => {
    const { t, authorize } = await setup();
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = await exportJWK(publicKey);
    const jwksBody = JSON.stringify({
      keys: [{ ...jwk, kid: 'k-priv', use: 'sig', alg: 'ES256' }],
    });
    vi.stubEnv('MCP_ISSUER_URL', 'https://finapp.example');

    const cimdUrl = 'https://private-target.example.test/client.json';
    const jwksUrl = 'https://private-target.example.test/jwks.json';
    const reg = await t.mutation(api.mcpOAuth.registerClient, {
      clientName: 'SSRF Verify Client',
      redirectUris: [redirectUri],
      tokenEndpointAuthMethod: 'private_key_jwt',
      jwksUri: jwksUrl,
    });

    const signAssertion = (jti: string) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'ES256', kid: 'k-priv' })
        .setIssuer(reg.client_id)
        .setSubject(reg.client_id)
        .setAudience('https://finapp.example/oauth/token')
        .setIssuedAt()
        .setExpirationTime('5m')
        .setJti(jti)
        .sign(privateKey);

    // Mint a valid grant first with a public IP so we can also test refreshWithClientAssertion.
    dnsLookupMock.mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }]);
    mockHttpsResponse({
      statusCode: 200,
      body: jwksBody,
      headers: { 'content-type': 'application/json' },
    });
    const initialCode = await authorize(reg.client_id);
    const grant = await t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
      code: initialCode,
      clientId: reg.client_id,
      redirectUri,
      codeVerifier: verifier,
      clientAssertion: await signAssertion('jti-seed-grant'),
    });
    expect(grant.refreshToken).toEqual(expect.any(String));
    httpsRequestMock.mockClear();

    const unsafeResolutions: Array<Array<{ address: string; family: number }>> = [
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '169.254.169.254', family: 4 }],
      [{ address: '10.0.0.1', family: 4 }],
      [{ address: '::1', family: 6 }],
      [{ address: '::ffff:127.0.0.1', family: 6 }],
      [{ address: '::ffff:7f00:1', family: 6 }],
      // Dual-stack host where one record is public and another is private must be rejected.
      [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.1', family: 4 },
      ],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '::1', family: 6 },
      ],
      // Empty DNS result must fail closed.
      [],
    ];

    let jtiCounter = 0;
    for (const records of unsafeResolutions) {
      dnsLookupMock.mockResolvedValue(records);

      await expect(
        t.action(api.mcpOAuthActions.resolveClient, { clientId: cimdUrl }),
      ).rejects.toThrow('CLIENT_METADATA_UNAVAILABLE');

      await expect(
        t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
          code: 'a'.repeat(64),
          clientId: reg.client_id,
          redirectUri,
          codeVerifier: verifier,
          clientAssertion: await signAssertion(`jti-ex-${(jtiCounter += 1)}`),
        }),
      ).rejects.toThrow('INVALID_CLIENT');

      await expect(
        t.action(api.mcpOAuthActions.refreshWithClientAssertion, {
          refreshToken: grant.refreshToken,
          clientId: reg.client_id,
          clientAssertion: await signAssertion(`jti-ref-${(jtiCounter += 1)}`),
        }),
      ).rejects.toThrow('INVALID_CLIENT');
    }

    // DNS lookup failure must also fail closed without opening an outbound connection.
    dnsLookupMock.mockRejectedValue(new Error('ENOTFOUND'));
    await expect(
      t.action(api.mcpOAuthActions.resolveClient, { clientId: cimdUrl }),
    ).rejects.toThrow('CLIENT_METADATA_UNAVAILABLE');
    await expect(
      t.action(api.mcpOAuthActions.exchangeWithClientAssertion, {
        code: 'a'.repeat(64),
        clientId: reg.client_id,
        redirectUri,
        codeVerifier: verifier,
        clientAssertion: await signAssertion('jti-dns-fail-ex'),
      }),
    ).rejects.toThrow('INVALID_CLIENT');
    await expect(
      t.action(api.mcpOAuthActions.refreshWithClientAssertion, {
        refreshToken: grant.refreshToken,
        clientId: reg.client_id,
        clientAssertion: await signAssertion('jti-dns-fail-ref'),
      }),
    ).rejects.toThrow('INVALID_CLIENT');

    expect(httpsRequestMock).not.toHaveBeenCalled();

    // Public IP resolution still succeeds for refreshWithClientAssertion and resolveClient.
    dnsLookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    mockHttpsResponse({
      statusCode: 200,
      body: jwksBody,
      headers: { 'content-type': 'application/json' },
    });
    const refreshed = await t.action(api.mcpOAuthActions.refreshWithClientAssertion, {
      refreshToken: grant.refreshToken,
      clientId: reg.client_id,
      clientAssertion: await signAssertion('jti-public-refresh'),
    });
    expect(refreshed.refreshToken).not.toBe(grant.refreshToken);

    const cimdDoc = JSON.stringify({
      client_id: clientId,
      client_name: 'ChatGPT',
      redirect_uris: [redirectUri],
      token_endpoint_auth_methods_supported: ['none'],
    });
    mockHttpsResponse({
      statusCode: 200,
      body: cimdDoc,
      headers: { 'content-type': 'application/json' },
    });
    const resolved = await t.action(api.mcpOAuthActions.resolveClient, { clientId });
    expect(resolved).toEqual({
      clientId,
      clientName: 'ChatGPT',
      redirectUris: [redirectUri],
    });

    // Oversized CIMD response fails closed with INVALID_CLIENT_METADATA.
    const oversizedCimdId = 'https://oversized.example.test/client.json';
    mockHttpsResponse({
      statusCode: 200,
      body: 'x'.repeat(CIMD_MAX_BYTES + 1),
      headers: { 'content-type': 'application/json' },
    });
    await expect(
      t.action(api.mcpOAuthActions.resolveClient, { clientId: oversizedCimdId }),
    ).rejects.toThrow('INVALID_CLIENT_METADATA');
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
