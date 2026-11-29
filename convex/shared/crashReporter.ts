/**
 * Client crash reporter core, shared by web, mobile and the admin console. Platform code
 * injects storage, transport and device facts; this module scrubs, rate-limits, queues
 * offline and flushes. Nothing here reads app state: reports carry diagnostics only.
 *
 *   const reporter = createCrashReporter({ storage, platform: 'web', appVersion, ... });
 *   reporter.setSender((payload) => convex.mutation(api.admin.crashes.report, payload));
 *   reporter.capture(error, { kind: 'render', componentStack });
 */
import {
  cleanBreadcrumbs,
  CRASH_LIMITS,
  isApiMismatch,
  scrubStack,
  scrubText,
  stripRoute,
} from '../admin/crashDomain';

export type CrashKind = 'render' | 'global' | 'promise' | 'convex' | 'manual';

export type CrashPayload = {
  clientId: string;
  installId: string;
  kind: CrashKind;
  name: string;
  message: string;
  stack?: string;
  componentStack?: string;
  route?: string;
  convexCode?: string;
  platform: string;
  appVersion: string;
  components?: Record<string, string>;
  clientBackendVersion?: string;
  clientApiVersion?: number;
  channel?: string;
  osVersion?: string;
  deviceModel?: string;
  jsEngine?: string;
  online: boolean;
  occurredAt: number;
  breadcrumbs: string[];
};

export type CrashStorage = {
  get: (key: string) => string | null | Promise<string | null>;
  set: (key: string, value: string) => void | Promise<void>;
};

export type CrashEnvironment = {
  osVersion?: string;
  deviceModel?: string;
  jsEngine?: string;
  channel?: string;
  online?: boolean;
  route?: string;
  backendVersion?: string;
  apiVersion?: number;
};

export type CrashReporterOptions = {
  storage: CrashStorage;
  platform: string;
  appVersion: string;
  components?: Record<string, string>;
  /** Live facts read at capture time (route, online, backend version …). */
  environment?: () => CrashEnvironment;
  now?: () => number;
  randomId?: () => string;
};

export const CRASH_RATE = {
  perMinute: 5,
  perHour: 30,
  /** The same error again within this window is dropped. */
  dedupeMs: 30_000,
  queueMax: 50,
} as const;

const QUEUE_KEY = 'finapp.crash.queue.v1';
const INSTALL_KEY = 'finapp.crash.install.v1';

function defaultId(): string {
  const bytes = new Uint8Array(16);
  const cryptoObject = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObject?.getRandomValues) cryptoObject.getRandomValues(bytes);
  else
    for (let index = 0; index < bytes.length; index += 1)
      bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Pulls `name`, `message`, `stack` and a Convex error code out of anything thrown. */
export function describeError(error: unknown): {
  name: string;
  message: string;
  stack?: string;
  convexCode?: string;
} {
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const data = record.data;
    const convexCode =
      data && typeof data === 'object' && typeof (data as { code?: unknown }).code === 'string'
        ? (data as { code: string }).code
        : typeof data === 'string' && /^[A-Z_]{3,60}$/.test(data)
          ? data
          : undefined;
    const message = typeof record.message === 'string' ? record.message : String(error);
    return {
      name: typeof record.name === 'string' ? record.name : 'Error',
      message,
      ...(typeof record.stack === 'string' ? { stack: record.stack } : {}),
      ...(convexCode
        ? { convexCode }
        : isApiMismatch(message)
          ? {
              convexCode: /Could not find public function/i.test(message)
                ? 'FUNCTION_NOT_FOUND'
                : 'VALIDATION_ERROR',
            }
          : {}),
    };
  }
  return { name: 'Error', message: typeof error === 'string' ? error : 'Unknown error' };
}

export function createCrashReporter(options: CrashReporterOptions) {
  const now = options.now ?? (() => Date.now());
  const randomId = options.randomId ?? defaultId;
  const breadcrumbs: string[] = [];
  const sent: number[] = [];
  const recent = new Map<string, number>();
  let sender: ((payload: CrashPayload) => Promise<unknown>) | null = null;
  let installId: string | null = null;
  // Queue reads and writes run one at a time so concurrent captures and flushes can't lose
  // each other's updates.
  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const next = chain.then(work, work);
    chain = next.catch(() => undefined);
    return next;
  }

  async function install(): Promise<string> {
    if (installId) return installId;
    try {
      const stored = await options.storage.get(INSTALL_KEY);
      if (stored && /^[0-9a-f]{16,64}$/.test(stored)) return (installId = stored);
    } catch {
      // Fall through to a fresh id.
    }
    installId = randomId();
    try {
      await options.storage.set(INSTALL_KEY, installId);
    } catch {
      // Storage may be unavailable (private mode); the id lives for this session.
    }
    return installId;
  }

  async function readQueue(): Promise<CrashPayload[]> {
    try {
      const raw = await options.storage.get(QUEUE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as CrashPayload[]) : [];
    } catch {
      return [];
    }
  }

  async function writeQueue(queue: CrashPayload[]) {
    try {
      await options.storage.set(QUEUE_KEY, JSON.stringify(queue.slice(-CRASH_RATE.queueMax)));
    } catch {
      // Best effort.
    }
  }

  function allowed(key: string, at: number): boolean {
    const last = recent.get(key);
    if (last !== undefined && at - last < CRASH_RATE.dedupeMs) return false;
    while (sent.length && at - sent[0]! > 3_600_000) sent.shift();
    if (sent.length >= CRASH_RATE.perHour) return false;
    if (sent.filter((time) => at - time < 60_000).length >= CRASH_RATE.perMinute) return false;
    recent.set(key, at);
    sent.push(at);
    return true;
  }

  async function flushNow(): Promise<void> {
    if (!sender) return;
    {
      let queue = await readQueue();
      while (queue.length && sender) {
        const next = queue[0]!;
        try {
          await sender(next);
        } catch (cause) {
          // Offline or the backend is unreachable: keep it for later. A rejected payload
          // (validation) is dropped so it can't block the queue.
          const text = cause instanceof Error ? cause.message : String(cause);
          if (!/ArgumentValidationError|CRASH_REJECTED|Could not find public function/.test(text))
            break;
        }
        queue = queue.slice(1);
        await writeQueue(queue);
      }
    }
  }

  function flush(): Promise<void> {
    return serial(flushNow);
  }

  return {
    /** Records an event kind ("nav:/group/:id", "action:sync"). Never pass user content. */
    breadcrumb(kind: string, detail?: string) {
      const entry = cleanBreadcrumbs([detail ? `${kind}:${detail}` : kind])[0];
      if (!entry) return;
      if (breadcrumbs[breadcrumbs.length - 1] === entry) return;
      breadcrumbs.push(entry);
      if (breadcrumbs.length > CRASH_LIMITS.breadcrumbs) breadcrumbs.shift();
    },

    /** Starts sending (queued reports flush now). Pass null to pause. */
    setSender(next: ((payload: CrashPayload) => Promise<unknown>) | null) {
      sender = next;
      if (next) void flush();
    },

    flush,

    /**
     * Captures an error. Returns the report's client id (for "Report this problem"), or null
     * when rate-limited or a duplicate.
     */
    capture(
      error: unknown,
      context: { kind: CrashKind; componentStack?: string } = { kind: 'manual' },
    ): string | null {
      const described = describeError(error);
      const at = now();
      if (!allowed(`${described.name}:${described.message.slice(0, 120)}`, at)) return null;
      const environment = options.environment?.() ?? {};
      const clientId = randomId();
      const payloadBase = {
        clientId,
        kind: described.convexCode && context.kind === 'promise' ? 'convex' : context.kind,
        name: scrubText(described.name, CRASH_LIMITS.name) || 'Error',
        message: scrubText(described.message),
        ...(described.stack ? { stack: scrubStack(described.stack) } : {}),
        ...(context.componentStack
          ? { componentStack: scrubStack(context.componentStack, CRASH_LIMITS.componentStack) }
          : {}),
        ...(environment.route ? { route: stripRoute(environment.route) } : {}),
        ...(described.convexCode ? { convexCode: described.convexCode.slice(0, 60) } : {}),
        platform: options.platform,
        appVersion: options.appVersion,
        ...(options.components ? { components: options.components } : {}),
        ...(environment.backendVersion
          ? { clientBackendVersion: environment.backendVersion.slice(0, 40) }
          : {}),
        ...(environment.apiVersion !== undefined
          ? { clientApiVersion: environment.apiVersion }
          : {}),
        ...(environment.channel ? { channel: environment.channel.slice(0, 40) } : {}),
        ...(environment.osVersion ? { osVersion: environment.osVersion.slice(0, 80) } : {}),
        ...(environment.deviceModel ? { deviceModel: environment.deviceModel.slice(0, 80) } : {}),
        ...(environment.jsEngine ? { jsEngine: environment.jsEngine.slice(0, 40) } : {}),
        online: environment.online ?? true,
        occurredAt: at,
        breadcrumbs: [...breadcrumbs],
      } satisfies Omit<CrashPayload, 'installId'>;
      void serial(async () => {
        const payload: CrashPayload = { ...payloadBase, installId: await install() };
        const queue = await readQueue();
        queue.push(payload);
        await writeQueue(queue);
      }).then(flush);
      return clientId;
    },
  };
}

export type CrashReporter = ReturnType<typeof createCrashReporter>;
