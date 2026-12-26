import type { Metadata } from 'next';
import { mcpIssuer } from '@finapp/mcp/oauth';
import { AppConsentScreen } from './screen';
import '../../mcp/auth.css';

export const metadata: Metadata = {
  title: 'Review app access',
  robots: { index: false, follow: false },
};

/** Consent for third-party apps using the public API (OAuth 2.1 code + PKCE). */
export default function AppConsentPage() {
  const issuer = process.env.MCP_ISSUER_URL?.trim() ? mcpIssuer() : undefined;
  return <AppConsentScreen issuer={issuer} />;
}
