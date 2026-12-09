import { api } from '@convex/_generated/api';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { mcpBackendClient, mcpResourceUrl, verifyMcpAccessToken } from '@finapp/mcp/oauth';
import type { McpPrincipal } from '@finapp/mcp/oauth';
import { createMcpServer } from '@finapp/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const requestIdHeader = 'X-FinApp-MCP-Request-ID';

function allowedOrigin(origin: string | null, request: Request): boolean {
  if (!origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const host = request.headers.get('host');
  const resourceOrigin = new URL(mcpResourceUrl()).origin;
  const sameOrigin = parsed.origin === resourceOrigin && (!host || host === parsed.host);
  const configuredOrigins = (process.env.MCP_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const clientOrigin =
    ['https://chatgpt.com', 'https://claude.ai', 'https://claude.com'].includes(parsed.origin) ||
    (parsed.protocol === 'http:' && ['localhost:6274', '127.0.0.1:6274'].includes(parsed.host));
  return sameOrigin || clientOrigin || configuredOrigins.includes(parsed.origin);
}
function withCors(response: Response, request: Request): Response {
  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigin(origin, request)) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set(
    'Access-Control-Expose-Headers',
    `WWW-Authenticate, MCP-Protocol-Version, ${requestIdHeader}`,
  );
  headers.set('Vary', 'Origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function unauthorized() {
  const metadata = new URL(
    '/.well-known/oauth-protected-resource/mcp',
    mcpResourceUrl(),
  ).toString();
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer resource_metadata="${metadata}", scope="finapp:read"`,
    },
  });
}
function configurationUnavailable() {
  return Response.json(
    { error: 'server_not_configured', detail: 'The MCP server is not configured yet.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}

function rejectedPost(
  request: Request,
  step: 'configuration' | 'origin' | 'token_verification' | 'identity' | 'grant' | 'transport',
  response: Response,
) {
  const requestId = crypto.randomUUID();
  console.warn('MCP request rejected', { step, requestId, status: response.status });
  const headers = new Headers(response.headers);
  headers.set(requestIdHeader, requestId);
  const tagged = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  return step === 'configuration' ? tagged : withCors(tagged, request);
}

function temporarilyUnavailable(
  request: Request,
  step: 'backend_client' | 'current_user' | 'access_policy',
  error: unknown,
) {
  const requestId = crypto.randomUUID();
  const convexRequestId =
    error instanceof Error
      ? /\[Request ID: ([a-f0-9]{16,32})\]/i.exec(error.message)?.[1]
      : undefined;
  console.error('MCP backend request failed', { step, requestId, convexRequestId });
  return withCors(
    Response.json(
      { error: 'backend_unavailable', requestId },
      { status: 503, headers: { 'Cache-Control': 'no-store', [requestIdHeader]: requestId } },
    ),
    request,
  );
}

function isConfigured(): boolean {
  try {
    mcpResourceUrl();
    return true;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  // Do not invoke origin/CORS handling until the resource URL is configured.
  if (!isConfigured()) return rejectedPost(request, 'configuration', configurationUnavailable());
  if (!allowedOrigin(request.headers.get('origin'), request)) {
    return rejectedPost(request, 'origin', new Response('Forbidden origin.', { status: 403 }));
  }
  const authorization = request.headers.get('authorization');
  const token = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token || token.length > 8_192) return withCors(unauthorized(), request);

  let principal: McpPrincipal | null;
  try {
    principal = await verifyMcpAccessToken(token);
  } catch {
    return rejectedPost(request, 'token_verification', unauthorized());
  }
  if (!principal || !principal.scopes.includes('finapp:read')) {
    return rejectedPost(request, 'token_verification', unauthorized());
  }

  let step: 'backend_client' | 'current_user' | 'access_policy' = 'backend_client';
  let client: Awaited<ReturnType<typeof mcpBackendClient>>;
  let policy;
  try {
    client = await mcpBackendClient(principal);
    step = 'current_user';
    const profile = await client.query(api.mcpOAuth.currentUser, {});
    if (!profile || profile.id !== principal.userId)
      return rejectedPost(request, 'identity', unauthorized());

    // Current grant scopes and access settings apply even to an older access token.
    step = 'access_policy';
    policy = await client.query(api.mcpOAuth.accessPolicy, { grantId: principal.grantId as never });
  } catch (error) {
    return temporarilyUnavailable(request, step, error);
  }
  if (!policy) return rejectedPost(request, 'grant', unauthorized());
  const scopes = policy.scopes;

  const server = createMcpServer(client, scopes, principal.grantId, policy.settings);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 1_048_576,
  });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    return response.status >= 400
      ? rejectedPost(request, 'transport', response)
      : withCors(response, request);
  } catch {
    return rejectedPost(
      request,
      'transport',
      new Response('MCP request could not be handled.', { status: 400 }),
    );
  } finally {
    await transport.close();
    await server.close();
  }
}

/**
 * A person opening the connector URL in a browser asks for HTML; MCP clients never do (they
 * send `Accept: text/event-stream` for the optional GET stream). Send people to the landing
 * page and keep the spec's 405 for everyone else.
 */
function wantsHtml(request: Request): boolean {
  const accept = request.headers.get('accept') ?? '';
  return /\btext\/html\b/i.test(accept) && !/\btext\/event-stream\b/i.test(accept);
}

export async function GET(request: Request) {
  if (wantsHtml(request)) {
    return new Response(null, {
      status: 303,
      headers: {
        // Relative, so the redirect stays on whatever public host the proxy served.
        Location: '/mcp/dashboard',
        'Cache-Control': 'no-store',
        Vary: 'Accept',
      },
    });
  }
  if (!isConfigured()) return configurationUnavailable();
  if (!allowedOrigin(request.headers.get('origin'), request)) {
    return new Response('Forbidden origin.', { status: 403 });
  }
  return withCors(
    new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS' } }),
    request,
  );
}

export async function DELETE(request: Request) {
  if (!isConfigured()) return configurationUnavailable();
  if (!allowedOrigin(request.headers.get('origin'), request)) {
    return new Response('Forbidden origin.', { status: 403 });
  }
  return withCors(
    new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS' } }),
    request,
  );
}

export async function OPTIONS(request: Request) {
  if (!isConfigured()) return configurationUnavailable();
  const origin = request.headers.get('origin');
  if (!allowedOrigin(origin, request) || !origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version, Accept',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    },
  });
}
