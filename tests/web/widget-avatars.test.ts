import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { createMcpServer } from '@finapp/mcp/server';
import { prepareWidgetAvatars } from '@finapp/mcp/widgetAvatars';
import { getWidget, widgetHtml, widgetScript, type WidgetId } from '@finapp/widgets';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ConvexHttpClient } from 'convex/browser';
import { getFunctionName } from 'convex/server';
import { expect, it, vi } from 'vitest';

const origin = 'https://avatar-fixture.convex.cloud';
const storageUrl = (index: number) =>
  `${origin}/api/storage/${index.toString(36).padStart(32, 'a')}`;
const lowWebp = new URL('../../assets/avatar/low/AV100.webp', import.meta.url);

function bootWidget(id: WidgetId, openai?: object) {
  const listeners = new Map<string, (event: object) => void>();
  const clicks = new Map<string, (event: object) => void>();
  const requests: Array<{ id?: number; method: string }> = [];
  const root = {
    innerHTML: '',
    getBoundingClientRect: () => ({ width: 300, height: 100 }),
    addEventListener: (name: string, handler: (event: object) => void) => clicks.set(name, handler),
  };
  const detail = { innerHTML: '' };
  const parent = { postMessage: (request: (typeof requests)[number]) => requests.push(request) };
  const document = {
    documentElement: {
      getAttribute: () => 'light',
      style: { setProperty() {} },
      scrollHeight: 100,
    },
    addEventListener() {},
    getElementById: (name: string) => (name === 'app' ? root : detail),
  };
  runInNewContext(widgetScript(getWidget(id)!, getWidget), {
    document,
    window: {
      openai,
      parent,
      addEventListener: (name: string, handler: (event: object) => void) =>
        listeners.set(name, handler),
    },
    atob,
    setTimeout() {},
    clearTimeout() {},
  });
  function deliver(message: object) {
    listeners.get('message')!({ source: parent, data: { jsonrpc: '2.0', ...message } });
  }
  return { root, detail, deliver, clicks, requests };
}

it('delivers only referenced presets in private MCP metadata and renders them by original result path', async () => {
  const fetchPhoto = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected fetch'));
  const backend = new ConvexHttpClient(origin);
  vi.spyOn(backend, 'query').mockImplementation(async (...[ref]) => {
    if (getFunctionName(ref) === 'avatars/queries:list') return [{ avatarId: 'AV100' }] as never;
    return {
      groupName: 'Weekend',
      items: [
        { id: 'first', senderName: 'Mo', senderAvatarId: 'AV100', text: 'First', createdAt: 1 },
        { id: 'second', senderName: 'Mo', senderAvatarId: 'AV100', text: 'Second', createdAt: 2 },
        {
          id: 'missing',
          senderName: 'Lee',
          senderAvatarId: 'AV101',
          senderAvatarUrl: 'https://legacy.example/photo.png',
          senderAvatarDataUri: 'data:image/png;base64,forged',
          text: 'Third',
          createdAt: 3,
        },
        { id: 'other', senderName: 'Kai', senderAvatarId: 'AV0', text: 'Fourth', createdAt: 4 },
        {
          id: 'mine',
          senderName: 'Me',
          senderAvatarId: 'AV1',
          mine: true,
          text: 'Mine',
          createdAt: 5,
        },
      ],
    } as never;
  });
  vi.spyOn(backend, 'mutation').mockResolvedValue(null as never);
  const server = createMcpServer(backend, ['finapp:read'], 'grant');
  const client = new Client({ name: 'widget-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const result = await client.callTool({
      name: 'finapp.groups.messages.list',
      arguments: { groupId: 'group' },
    });
    const image = `data:image/webp;base64,${(await readFile(lowWebp)).toString('base64')}`;
    const avatarZero = await readFile(new URL('../../assets/avatar/low/AV0.webp', import.meta.url));
    const otherImage = `data:image/webp;base64,${avatarZero.toString('base64')}`;
    expect(result._meta?.finappAvatars).toEqual({
      images: [image, otherImage],
      placements: [
        [['items', 0], 'senderAvatar', 0],
        [['items', 1], 'senderAvatar', 0],
        [['items', 3], 'senderAvatar', 1],
      ],
    });
    const publicResult = { content: result.content, structuredContent: result.structuredContent };
    expect(JSON.stringify(publicResult)).not.toMatch(
      /senderAvatar|data:image|legacy\.example|AV100/,
    );
    expect(widgetHtml('groups.chat')).not.toContain(image);
    const catalog = await client.callTool({ name: 'finapp.personal.avatars.list', arguments: {} });
    expect(catalog.structuredContent).toEqual({ data: { items: [{ avatarId: 'AV100' }] } });
    expect(catalog._meta?.finappAvatars).toBeUndefined();
    expect(fetchPhoto).not.toHaveBeenCalled();

    const { data: publicData } = result.structuredContent as { data: { items: object[] } };
    publicData.items.forEach(Object.freeze);
    Object.freeze(publicData.items);
    Object.freeze(publicData);
    const widget = bootWidget('groups.chat');
    widget.deliver({ method: 'ui/notifications/tool-result', params: result });
    expect(widget.root.innerHTML.split(image)).toHaveLength(3);
    expect(widget.root.innerHTML.split(otherImage)).toHaveLength(2);
    expect(widget.root.innerHTML).toContain('Lee');
    expect(publicData.items[0]).not.toHaveProperty('senderAvatarDataUri');
    widget.deliver({ method: 'ui/notifications/tool-result', params: publicResult });
    expect(widget.root.innerHTML).not.toContain('data:image');

    const chatgpt = bootWidget('groups.chat', {
      toolOutput: result.structuredContent,
      toolResponseMetadata: result._meta,
    });
    expect(chatgpt.root.innerHTML.split(image)).toHaveLength(3);
  } finally {
    await client.close();
    await server.close();
  }
});

it('hydrates actor avatars when an expense opens the history action in place', async () => {
  const image = `data:image/webp;base64,${(await readFile(lowWebp)).toString('base64')}`;
  const widget = bootWidget('expense');
  widget.deliver({ id: widget.requests[0]!.id, result: { protocolVersion: '2026-01-26' } });
  await setImmediate();
  widget.deliver({
    method: 'ui/notifications/tool-result',
    params: {
      structuredContent: { data: { id: 'expense', title: 'Dinner', group: { name: 'Weekend' } } },
    },
  });
  const attrs: Record<string, string> = {
    'data-call': 'finapp.groups.expenses.history',
    'data-args': '{"expenseId":"expense"}',
    'data-view': 'groups.expenseHistory',
    'data-into': 'fa-history',
  };
  const button = {
    getAttribute: (name: string) => attrs[name] ?? null,
    hasAttribute: (name: string) => Object.hasOwn(attrs, name),
    closest: () => null,
  };
  widget.clicks.get('click')!({ target: { closest: () => button } });
  const request = widget.requests.find((entry) => entry.method === 'tools/call');
  expect(request?.id).toBeTypeOf('number');
  widget.deliver({
    id: request?.id,
    result: {
      structuredContent: { data: { events: [{ actorName: 'Mo', summary: 'Added dinner' }] } },
      _meta: {
        finappAvatars: {
          images: [image],
          placements: [[['events', 0], 'actorAvatar', 0]],
        },
      },
    },
  });
  await setImmediate();
  expect(widget.detail.innerHTML).toContain(image);
  expect(widget.detail.innerHTML).toContain('Added dinner');
});

it('never requests untrusted origins, alternate routes, noncanonical paths or a forged row path', async () => {
  const fetchPhoto = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected fetch'));
  const safe = storageUrl(1);
  const unsafe = [
    safe.replace(origin, 'http://avatar-fixture.convex.cloud'),
    safe.replace(origin, 'https://avatar-fixture.convex.cloud.example'),
    safe.replace(origin, 'https://avatar-fixture.convex.cloud@legacy.example'),
    safe.replace(origin, 'https://legacy.example@avatar-fixture.convex.cloud'),
    safe.replace(origin, 'https://127.0.0.1'),
    safe.replace('/api/storage/', '/api/storage/../storage/'),
    safe.replace('/api/storage/', '/api%2fstorage/'),
    safe.replace('/api/storage/', '/api/query/'),
    safe.replace('/api/storage/', '/api/storage//'),
    `${safe}?raw=1`,
    `${safe}#photo`,
  ];
  const data = {
    items: unsafe.map((url) => ({ avatarUrl: url, displayName: 'Person' })),
    'items.*': { avatarUrl: safe },
  };
  expect(await prepareWidgetAvatars(data, origin, 'people.friends')).toBeUndefined();
  expect(
    await prepareWidgetAvatars({ items: [{ avatarUrl: safe }] }, undefined, 'people.friends'),
  ).toBeUndefined();
  expect(fetchPhoto).not.toHaveBeenCalled();
  expect(data.items).toEqual(unsafe.map(() => ({ displayName: 'Person' })));
});

it('deduplicates uploaded photos and rejects redirects, missing bodies, MIME mismatches and oversized streams', async () => {
  const photo = await readFile(lowWebp);
  const cancel = vi.fn();
  const fetchPhoto = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    switch (input) {
      case storageUrl(1):
        return new Response(photo, { headers: { 'content-type': 'image/webp' } });
      case storageUrl(2):
        return new Response(null, {
          status: 302,
          headers: { location: 'https://legacy.example/photo' },
        });
      case storageUrl(3):
        return new Response(null, { status: 404 });
      case storageUrl(4):
        return new Response(photo, { headers: { 'content-type': 'image/png' } });
      case storageUrl(5):
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(64 * 1024 + 1));
            },
            cancel,
          }),
          { headers: { 'content-type': 'image/webp' } },
        );
      default:
        throw new Error(`Unexpected fetch ${String(input)}`);
    }
  });
  const data = { items: [1, 1, 2, 3, 4, 5].map((index) => ({ avatarUrl: storageUrl(index) })) };
  const media = await prepareWidgetAvatars(data, origin, 'people.friends');
  expect(fetchPhoto).toHaveBeenCalledTimes(5);
  expect(cancel).toHaveBeenCalledOnce();
  expect(media).toEqual({
    images: [`data:image/webp;base64,${photo.toString('base64')}`],
    placements: [
      [['items', 0], 'avatar', 0],
      [['items', 1], 'avatar', 0],
    ],
  });
});

it('bounds per-result remote reads, concurrent work and serialized metadata size', async () => {
  const bytes = new Uint8Array(64 * 1024);
  bytes.set([0xff, 0xd8, 0xff]);
  let active = 0;
  let highWater = 0;
  const fetchPhoto = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    highWater = Math.max(highWater, ++active);
    await Promise.resolve();
    active--;
    return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
  });
  const items = Array.from({ length: 25 }, (_, i) => ({ avatarUrl: storageUrl(i) }));
  const media = await prepareWidgetAvatars({ items }, origin, 'people.friends');
  expect(fetchPhoto).toHaveBeenCalledTimes(12);
  expect(highWater).toBeLessThanOrEqual(4);
  expect(JSON.stringify(media).length).toBeLessThanOrEqual(256 * 1024);
  expect(media?.placements).toEqual([
    [['items', 0], 'avatar', 0],
    [['items', 1], 'avatar', 1],
  ]);
});

it('aborts a stalled storage read and falls back without exposing its URL', async () => {
  const deadline = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  const fetchPhoto = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
    const { promise, reject } = Promise.withResolvers<Response>();
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
    return promise;
  });
  const data = { items: [{ displayName: 'Mo', avatarUrl: storageUrl(1) }] };
  const result = prepareWidgetAvatars(data, origin, 'people.friends');
  expect(fetchPhoto).toHaveBeenCalledOnce();
  expect(timeout).toHaveBeenCalledWith(1_500);
  deadline.abort();
  expect(await result).toBeUndefined();
  expect(data).toEqual({ items: [{ displayName: 'Mo' }] });
});
