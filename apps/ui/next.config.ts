import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Same transpile setup as apps/web: the workspace packages ship TypeScript source.
  transpilePackages: ['@finapp/ui', '@finapp/widgets'],
  env: {
    NEXT_PUBLIC_GIT_SHA: (process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7),
  },
};

export default nextConfig;
