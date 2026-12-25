import {
  McpUiInitializeRequestSchema,
  McpUiMessageRequestSchema,
  McpUiSizeChangedNotificationSchema,
} from '@modelcontextprotocol/ext-apps';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { CallToolRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Page } from 'playwright';

interface FixtureWindow extends Window {
  widgetCspError(directive: string): Promise<void>;
  handleWidgetMessage(message: unknown): Promise<object | undefined>;
}

const strictInitialize = McpUiInitializeRequestSchema.extend({
  params: McpUiInitializeRequestSchema.shape.params.strict(),
});

export async function mountWidget(
  page: Page,
  client: Client,
  html: string,
  initial: CallToolResult,
) {
  const errors: string[] = [];
  const sizes: Array<{ width?: number; height?: number }> = [];
  const followUps: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.exposeFunction('widgetCspError', (directive: string) => errors.push(directive));
  await page.addInitScript(() => {
    window.addEventListener('securitypolicyviolation', (event) => {
      // Playwright installs these bindings with exposeFunction.
      const fixture = window as unknown as FixtureWindow;
      void fixture.widgetCspError(event.violatedDirective);
    });
  });
  await page.exposeFunction(
    'handleWidgetMessage',
    async (message: { method: string; id?: number; params?: unknown }) => {
      switch (message.method) {
        case 'ui/initialize': {
          const { params } = strictInitialize.parse(message);
          return {
            id: message.id,
            result: {
              protocolVersion: params.protocolVersion,
              hostInfo: { name: 'strict-browser-fixture', version: '1.0.0' },
              hostCapabilities: { serverTools: {}, message: { text: {} } },
              hostContext: {
                theme: 'dark',
                displayMode: 'inline',
                availableDisplayModes: ['inline'],
              },
            },
          };
        }
        case 'ui/notifications/initialized':
          return { method: 'ui/notifications/tool-result', params: initial };
        case 'ui/notifications/size-changed':
          sizes.push(McpUiSizeChangedNotificationSchema.parse(message).params);
          return;
        case 'tools/call': {
          const { params } = CallToolRequestSchema.parse(message);
          return { id: message.id, result: await client.callTool(params) };
        }
        case 'ui/message': {
          const { params } = McpUiMessageRequestSchema.parse(message);
          for (const block of params.content) if (block.type === 'text') followUps.push(block.text);
          return { id: message.id, result: {} };
        }
      }
    },
  );
  await page.route('https://host.test/', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>MCP Apps host</title>',
    }),
  );
  await page.goto('https://host.test/');
  await page.evaluate((resource) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.width = '340px';
    frame.srcdoc = resource;
    window.addEventListener('message', async (event) => {
      if (event.source !== frame.contentWindow || event.data?.jsonrpc !== '2.0') return;
      const fixture = window as unknown as FixtureWindow;
      const response = await fixture.handleWidgetMessage(event.data);
      if (response) frame.contentWindow!.postMessage({ jsonrpc: '2.0', ...response }, '*');
    });
    document.body.append(frame);
  }, html);
  return { frame: page.frameLocator('iframe'), errors, sizes, followUps };
}
