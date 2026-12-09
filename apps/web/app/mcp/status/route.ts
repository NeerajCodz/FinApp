import {
  mcpConvexUrl,
  mcpIssuer,
  mcpResourceUrl,
  prepareMcpAccessTokenSigner,
  verifyMcpAccessToken,
} from '@finapp/mcp/oauth';
import { BACKEND_INFO } from '@convex/shared/version';
import { MCP_SERVER_VERSION, toolCatalog } from '@finapp/mcp/server';
import { listWidgets } from '@finapp/mcp/widgets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Check = 'ok' | 'missing' | 'unreachable';

async function check(run: () => unknown): Promise<Check> {
  try {
    await run();
    return 'ok';
  } catch {
    return 'missing';
  }
}

type BackendStatus = {
  status: Check | 'outdated';
  version?: string;
  schemaVersion?: number;
};

function backendSiteOrigin() {
  const apiUrl = new URL(mcpConvexUrl());
  // The .cloud /version reports the Convex runtime, not our app's deployed schema.
  if (apiUrl.hostname.endsWith('.convex.cloud')) {
    apiUrl.hostname = apiUrl.hostname.replace(/\.convex\.cloud$/, '.convex.site');
    return apiUrl.origin;
  }
  return process.env.MCP_CONVEX_SITE_URL?.trim() || process.env.CONVEX_SITE_URL?.trim();
}

async function backendStatus(): Promise<BackendStatus> {
  try {
    const origin = backendSiteOrigin();
    if (!origin) return { status: 'missing' };
    const response = await fetch(new URL('/version', origin), {
      signal: AbortSignal.timeout(3_000),
      cache: 'no-store',
    });
    if (!response.ok) return { status: 'unreachable' };
    const { version, schemaVersion } = await response.json();
    if (typeof version !== 'string' || !Number.isSafeInteger(schemaVersion))
      return { status: 'unreachable' };
    return {
      status: schemaVersion < BACKEND_INFO.schemaVersion ? 'outdated' : 'ok',
      version,
      schemaVersion,
    };
  } catch {
    return { status: 'unreachable' };
  }
}

/**
 * Public, data-free health summary for the dashboard's live "server status" check. "ok" only
 * when the endpoint, issuer, token signing and backend are all usable.
 */
export async function GET() {
  let endpoint: string | null;
  try {
    endpoint = mcpResourceUrl();
  } catch {
    endpoint = null;
  }
  const [issuer, signing, backend] = await Promise.all([
    check(mcpIssuer),
    // Sign and verify a probe token: proves the private key, key id and public key match.
    check(async () => {
      const sign = await prepareMcpAccessTokenSigner();
      const principal = await verifyMcpAccessToken(await sign('status-probe', 'status-probe', []));
      if (!principal) throw new Error('MCP_SIGNING_MISMATCH');
    }),
    backendStatus(),
  ]);
  const checks = {
    endpoint: endpoint ? 'ok' : 'missing',
    issuer,
    signing,
    backend: backend.status,
  } as const;
  const healthy = Object.values(checks).every((value) => value === 'ok');
  const configured = endpoint && issuer === 'ok' && signing === 'ok';
  const tools = toolCatalog();
  return Response.json(
    {
      status: healthy ? 'ok' : configured ? 'degraded' : 'not_configured',
      checks,
      backend: {
        version: backend.version,
        schemaVersion: backend.schemaVersion,
        expectedSchemaVersion: BACKEND_INFO.schemaVersion,
      },
      name: 'finapp',
      version: MCP_SERVER_VERSION,
      transport: 'streamable-http',
      endpoint,
      authorization: endpoint
        ? new URL('/.well-known/oauth-protected-resource/mcp', endpoint).toString()
        : null,
      // Discovery tools (catalog + four domain parents) are registered alongside these.
      toolCount: tools.length + 5,
      widgetCount: listWidgets().length,
      checkedAt: Date.now(),
    },
    { status: healthy ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
