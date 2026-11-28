import { describe, expect, it } from 'vitest';
import { toolCatalog } from '../../packages/mcp/src/server';
import {
  MOBILE_MCP_DESTRUCTIVE_TOOL_NAMES,
  MOBILE_MCP_TOOL_NAMES,
} from '../../packages/mcp/src/mobileCatalog';

describe('mobile MCP catalog', () => {
  it('matches the server catalog names and destructive tools', () => {
    const serverTools = toolCatalog();

    expect([...MOBILE_MCP_TOOL_NAMES].sort()).toEqual(serverTools.map(({ name }) => name).sort());
    expect([...MOBILE_MCP_DESTRUCTIVE_TOOL_NAMES].sort()).toEqual(
      serverTools
        .filter(({ destructive }) => destructive)
        .map(({ name }) => name)
        .sort(),
    );
  });
});
