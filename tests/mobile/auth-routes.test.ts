import { describe, expect, it } from 'vitest';
import { isGroupInvitationToken, isMcpReturnPath } from '../../apps/mobile/lib/authRoutes';

describe('mobile auth routes', () => {
  it('accepts only local MCP paths as onboarding return destinations', () => {
    expect(isMcpReturnPath('/mcp/dashboard')).toBe(true);
    expect(isMcpReturnPath('/mcp/authorize?client_id=client#review')).toBe(true);
    expect(isMcpReturnPath('/mcp/../settings')).toBe(false);
    expect(isMcpReturnPath('//evil.example/mcp/dashboard')).toBe(false);
    expect(isMcpReturnPath('https://evil.example/mcp/dashboard')).toBe(false);
    expect(isMcpReturnPath('/mcp\\\\evil.example')).toBe(false);
    expect(isMcpReturnPath(undefined)).toBe(false);
  });

  it('continues to validate group invitation tokens', () => {
    expect(isGroupInvitationToken('a'.repeat(64))).toBe(true);
    expect(isGroupInvitationToken('../mcp/dashboard')).toBe(false);
  });
});
