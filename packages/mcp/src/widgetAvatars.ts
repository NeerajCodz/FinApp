import { Buffer } from 'node:buffer';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const MAX_IMAGE_BYTES = 64 * 1024;
const MAX_METADATA_BYTES = 256 * 1024;
const MAX_IMAGES = 128;
const MAX_PLACEMENTS = 512;
const MAX_STORAGE_READS = 12;
const READ_CONCURRENCY = 4;
const MAX_ACTIVE_STORAGE_READS = 8;
const STORAGE_TIMEOUT_MS = 1_500;
const PRESET = /^AV(?:0|[1-9][0-9]?|100)$/;
const STORAGE_ID = /^[a-z0-9]{32}$/;
const MEDIA_FIELD = /^(?:avatar|[a-z][a-zA-Z]*Avatar)(?:Id|Url|StorageId|DataUri)$/;
const INLINE_MESSAGE_KINDS = {
  ai: true,
  expense: true,
  payment: true,
  settlement: true,
  system: true,
};

type Path = Array<string | number>;
type Placement = [path: Path, slot: string, imageIndex: number];
type Source = { kind: 'preset' | 'storage'; value: string };
type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

const personRows = { 'items.*': ['avatar'] };
// Only paths consumed by a renderer may trigger I/O. Other results still have media fields removed.
const widgetSlots: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  expense: { 'group.payers.*': ['avatar'], 'group.participants.*': ['avatar'] },
  groupBalances: { 'members.*': ['avatar'] },
  'lists.detail': { 'members.*': ['avatar'] },
  'groups.members': personRows,
  'groups.invitations': { 'items.*.inviter': ['avatar'] },
  'groups.expenseHistory': { 'events.*': ['actorAvatar'] },
  'groups.settlements': { 'items.*': ['fromAvatar', 'toAvatar'] },
  'groups.chat': { 'items.*': ['senderAvatar'] },
  'people.friends': personRows,
  'people.search': personRows,
  'people.profile': { '': ['avatar'], 'relationship.mutualFriends.*': ['avatar'] },
  'people.suggestions': personRows,
  'people.frequent': personRows,
  'people.requests': { 'items.*.person': ['avatar'] },
  'chats.conversations': { 'items.*.person': ['avatar'] },
  'chats.inbox': personRows,
  'chats.thread': { '': ['avatar'], 'items.*': ['senderAvatar'] },
  'people.analytics': { profile: ['avatar'] },
  'notifications.list': { 'items.*': ['actorAvatar'] },
  'settings.profile': { '': ['avatar'] },
};

const checkoutAvatarDir = resolve(process.cwd(), 'assets/avatar/low');
const avatarDir = existsSync(checkoutAvatarDir)
  ? checkoutAvatarDir
  : resolve(process.cwd(), '../../assets/avatar/low');
let activeStorageReads = 0;

function trustedStoragePrefix(connectionUrl: string | undefined): string | undefined {
  if (!connectionUrl) return undefined;
  try {
    const url = new URL(connectionUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      return `${url.origin}/api/storage/`;
    }
  } catch {
    // An unavailable or local HTTP connection cannot supply widget photos.
  }
}

function imageSignature(bytes: Buffer, mime: ImageMime) {
  if (mime === 'image/png') return bytes.subarray(0, 8).equals(PNG_SIGNATURE);
  if (mime === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function inlineImage(bytes: Buffer, mime: ImageMime) {
  return bytes.length <= MAX_IMAGE_BYTES && imageSignature(bytes, mime)
    ? `data:${mime};base64,${bytes.toString('base64')}`
    : undefined;
}

async function readStoragePhoto(url: string, deadline: AbortSignal) {
  if (deadline.aborted || activeStorageReads >= MAX_ACTIVE_STORAGE_READS) return undefined;
  activeStorageReads++;
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: deadline,
    });
    const body = response.body;
    if (!body) return undefined;
    const mime = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    const declaredSize = response.headers.get('content-length');
    if (
      response.status !== 200 ||
      response.redirected ||
      (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') ||
      (declaredSize !== null &&
        (!/^\d+$/.test(declaredSize) || Number(declaredSize) > MAX_IMAGE_BYTES))
    ) {
      void body.cancel().catch(() => {});
      return undefined;
    }
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    let done = false;
    try {
      while (!deadline.aborted) {
        const part = await reader.read();
        if (part.done) {
          done = true;
          break;
        }
        size += part.value.byteLength;
        if (size > MAX_IMAGE_BYTES) return undefined;
        if (part.value.byteLength) chunks.push(part.value);
      }
      if (!done || deadline.aborted) return undefined;
      const first = chunks[0];
      if (!first) return undefined;
      const bytes =
        chunks.length === 1
          ? Buffer.from(first.buffer, first.byteOffset, first.byteLength)
          : Buffer.concat(chunks, size);
      return inlineImage(bytes, mime);
    } finally {
      if (!done) void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } catch {
    // A deleted or unreachable photo must not fail the tool call.
    return undefined;
  } finally {
    activeStorageReads--;
  }
}

async function readPreset(id: string) {
  try {
    return inlineImage(await readFile(resolve(avatarDir, `${id}.webp`)), 'image/webp');
  } catch {
    // A missing packaged asset falls back to initials.
    return undefined;
  }
}

/** Removes media descriptors from the presentation copy and returns only the widget's inline assets. */
export async function prepareWidgetAvatars(
  data: unknown,
  connectionUrl: string | undefined,
  widgetId: string | undefined,
  keepCatalogIds = false,
) {
  const selectors =
    widgetId && Object.hasOwn(widgetSlots, widgetId) ? widgetSlots[widgetId] : undefined;
  const prefix = selectors ? trustedStoragePrefix(connectionUrl) : undefined;
  const sources = new Map<string, Source>();
  const targets: Array<{ path: Path; slot: string; key: string }> = [];
  const path: Path = [];
  let storageReads = 0;

  function visit(node: unknown) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        path.push(i);
        visit(node[i]);
        path.pop();
      }
      return;
    }
    const row = node as Record<string, unknown>;
    let selected = false;
    for (const key of Object.keys(row)) {
      if (!MEDIA_FIELD.test(key)) {
        path.push(key);
        visit(row[key]);
        path.pop();
        continue;
      }
      if (!selected && selectors && targets.length < MAX_PLACEMENTS) {
        selected = true;
        const shape = path
          .map((step) => {
            if (typeof step === 'number') return '*';
            return /^[a-zA-Z][a-zA-Z0-9]*$/.test(step) ? step : '?';
          })
          .join('.');
        const slots = Object.hasOwn(selectors, shape) ? selectors[shape] : undefined;
        for (const slot of slots ?? []) {
          if (targets.length === MAX_PLACEMENTS) break;
          if (
            slot === 'senderAvatar' &&
            (row.mine === true ||
              (typeof row.kind === 'string' && Object.hasOwn(INLINE_MESSAGE_KINDS, row.kind)))
          ) {
            continue;
          }
          const id = row[`${slot}Id`];
          const url = row[`${slot}Url`];
          // Presets take priority, matching the first-party avatar picker.
          const source: Source | undefined =
            typeof id === 'string' && PRESET.exec(id)?.[0] === id
              ? { kind: 'preset', value: id }
              : prefix &&
                  typeof url === 'string' &&
                  url.length === prefix.length + 32 &&
                  url.startsWith(prefix) &&
                  STORAGE_ID.test(url.slice(prefix.length))
                ? { kind: 'storage', value: url }
                : undefined;
          if (!source) continue;
          if (!sources.has(source.value)) {
            if (
              sources.size >= MAX_IMAGES ||
              (source.kind === 'storage' && storageReads >= MAX_STORAGE_READS)
            ) {
              continue;
            }
            sources.set(source.value, source);
            if (source.kind === 'storage') storageReads++;
          }
          targets.push({ path: [...path], slot, key: source.value });
        }
      }
      if (!keepCatalogIds || key !== 'avatarId') delete row[key];
    }
  }
  visit(data);
  if (!sources.size) return undefined;

  const deadline = AbortSignal.timeout(STORAGE_TIMEOUT_MS);
  const sourceIterator = sources.values();
  const loaded = new Map<string, string>();
  await Promise.all(
    Array.from({ length: Math.min(READ_CONCURRENCY, sources.size) }, async () => {
      for (const source of sourceIterator) {
        const image =
          source.kind === 'preset'
            ? await readPreset(source.value)
            : await readStoragePhoto(source.value, deadline);
        if (image) loaded.set(source.value, image);
      }
    }),
  );
  const images: string[] = [];
  const placements: Placement[] = [];
  const imageIndices = new Map<string, number>();
  let remaining = MAX_METADATA_BYTES - 64;
  for (const { path, slot, key } of targets) {
    const image = loaded.get(key);
    if (!image) continue;
    const existing = imageIndices.get(key);
    const index = existing ?? images.length;
    const placement: Placement = [path, slot, index];
    const cost =
      JSON.stringify(placement).length + 1 + (existing === undefined ? image.length + 3 : 0);
    if (cost > remaining) continue;
    remaining -= cost;
    if (existing === undefined) {
      imageIndices.set(key, index);
      images.push(image);
    }
    placements.push(placement);
  }
  return placements.length ? { images, placements } : undefined;
}
