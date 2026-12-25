import { resolve } from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@finapp/ui', '@finapp/widgets', '@finapp/mcp'],
  outputFileTracingRoot: resolve(__dirname, '../..'),
  outputFileTracingIncludes: {
    '/mcp': ['../../assets/avatar/low/AV*.webp'],
  },
  // Never include development-only design and marketing assets in server functions.
  outputFileTracingExcludes: {
    '/*': [
      '../../design-references/**/*',
      '../../assets/banner/**/*',
      '../../assets/poster/**/*',
      '../../assets/marketing/**/*',
    ],
  },
  // Shown on the About page and in copied diagnostics.
  env: {
    NEXT_PUBLIC_GIT_SHA: (process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7),
    NEXT_PUBLIC_DEPLOY_ENV: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      // Prevent leaking OAuth/MCP query parameters (code_challenge, state, redirect_uri) via Referer.
      {
        source: '/oauth/consent',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/oauth/authorize',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/mcp/authorize',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/group/:id/expenses/new',
        destination: '/split/new?groupId=:id',
        permanent: false,
      },
      // Budgets are category limits now: old budget pages open Categories.
      { source: '/budgets', destination: '/categories', permanent: false },
      { source: '/budgets/:path*', destination: '/categories', permanent: false },
      { source: '/budget/:path*', destination: '/categories', permanent: false },
    ];
  },
};

export default nextConfig;
