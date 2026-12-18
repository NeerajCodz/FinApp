'use node';

/**
 * Outbound webhook HTTP delivery in Convex's Node action runtime with connection-time DNS
 * validation to block DNS-based SSRF and DNS rebinding (TOCTOU).
 */
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { v } from 'convex/values';
import { internalAction } from '../_generated/server';
import { internal } from '../_generated/api';
import {
  checkWebhookUrl,
  classifyResponse,
  deriveWebhookSecret,
  isBlockedIp,
  signatureHeader,
} from './webhookSigning';

const DELIVERY_TIMEOUT_MS = 10_000;

export class BlockedWebhookAddressError extends Error {
  readonly code = 'BLOCKED_URL';

  constructor(message = 'Webhook destination resolved to a blocked IP address.') {
    super(message);
    this.name = 'BlockedWebhookAddressError';
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

type CustomLookup = (
  hostname: string,
  options: dns.LookupOptions | number | undefined,
  callback: LookupCallback,
) => void;

/**
 * Resolves all A and AAAA records for a hostname and rejects the connection if ANY resolved
 * address is blocked, pinning the validated address(es) to the socket connect call.
 */
export function createSafeLookup(): CustomLookup {
  return (hostname, options, callback) => {
    const returnAll = typeof options === 'object' && options !== null && Boolean(options.all);
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) {
        callback(err, '', 4);
        return;
      }
      if (!addresses || addresses.length === 0) {
        const notFound = new Error(`ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
        notFound.code = 'ENOTFOUND';
        callback(notFound, '', 4);
        return;
      }
      if (addresses.some((entry) => isBlockedIp(entry.address))) {
        callback(new BlockedWebhookAddressError() as NodeJS.ErrnoException, '', 4);
        return;
      }
      if (returnAll) {
        callback(null, addresses);
        return;
      }
      const first = addresses[0]!;
      callback(null, first.address, first.family);
    });
  };
}

function isAbortError(cause: unknown): boolean {
  if (!(cause instanceof Error)) return false;
  if (cause.name === 'AbortError') return true;
  return (cause as NodeJS.ErrnoException).code === 'ABORT_ERR';
}

function postWebhook(
  targetUrl: string,
  headers: Record<string, string>,
  body: string,
  signal: AbortSignal,
): Promise<{ status: number }> {
  const parsed = new URL(targetUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) !== 0 && isBlockedIp(host)) {
    return Promise.reject(new BlockedWebhookAddressError());
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const req = https.request(
      parsed,
      {
        method: 'POST',
        agent: false,
        lookup: createSafeLookup() as never,
        signal,
        headers: {
          ...headers,
          'Content-Length': String(Buffer.byteLength(body, 'utf8')),
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        res.destroy();
        finish(() => resolve({ status }));
      },
    );

    req.on('error', (cause) => {
      finish(() => reject(cause));
    });

    req.end(body);
  });
}

export const deliver = internalAction({
  args: { deliveryId: v.id('webhookDeliveries') },
  handler: async (ctx, { deliveryId }) => {
    const context = await ctx.runQuery(internal.publicApi.webhooks.deliveryContext, {
      deliveryId,
    });
    if (!context) {
      await ctx.runMutation(internal.publicApi.webhooks.recordDelivery, {
        deliveryId,
        outcome: 'skipped',
      });
      return;
    }
    // Grandfather previously permitted HTTPS ports >= 1024 on already-registered endpoints so
    // rollout does not disable existing public webhooks; new registrations/URL updates enforce
    // 443/8443 only, and postWebhook still validates every DNS-resolved IP at connect time.
    const checked = checkWebhookUrl(context.url, { allowLegacyHighPorts: true });
    if (!checked.ok) {
      await ctx.runMutation(internal.publicApi.webhooks.recordDelivery, {
        deliveryId,
        outcome: 'gone',
        errorCode: 'blocked_url',
      });
      return;
    }
    let secrets: string[];
    try {
      secrets = await Promise.all(
        context.salts.map((salt) =>
          deriveWebhookSecret(process.env.WEBHOOK_SECRET_KEY, context.endpointId, salt),
        ),
      );
    } catch {
      await ctx.runMutation(internal.publicApi.webhooks.recordDelivery, {
        deliveryId,
        outcome: 'retry',
        errorCode: 'not_configured',
      });
      return;
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
    let status: number | undefined;
    let errorCode: string | undefined;
    let blocked = false;
    try {
      const response = await postWebhook(
        checked.url,
        {
          'Content-Type': 'application/json',
          'User-Agent': 'FinApp-Webhooks/1.0',
          'FinApp-Event-Id': context.publicEventId,
          'FinApp-Event-Type': context.eventType,
          'FinApp-Delivery-Attempt': String(context.attempt),
          'FinApp-Signature': await signatureHeader(secrets, timestamp, context.payload),
        },
        context.payload,
        controller.signal,
      );
      status = response.status;
    } catch (cause) {
      if (cause instanceof BlockedWebhookAddressError) {
        blocked = true;
        errorCode = 'blocked_url';
      } else {
        errorCode = isAbortError(cause) ? 'timeout' : 'network_error';
      }
    } finally {
      clearTimeout(timer);
    }

    if (blocked) {
      await ctx.runMutation(internal.publicApi.webhooks.recordDelivery, {
        deliveryId,
        outcome: 'gone',
        errorCode: 'blocked_url',
      });
      return;
    }

    const kind = status === undefined ? 'retry' : classifyResponse(status);
    await ctx.runMutation(internal.publicApi.webhooks.recordDelivery, {
      deliveryId,
      outcome: kind === 'success' ? 'success' : kind === 'gone' ? 'gone' : 'retry',
      responseStatus: status,
      durationMs: Date.now() - started,
      errorCode,
    });
  },
});
