import type { NextConfig } from 'next';

/**
 * The browser only talks to this origin; cookies and upload/download streams are
 * proxied to the API so the session cookie stays first-party during local use.
 */
const apiBaseUrl = process.env.API_BASE_URL ?? 'http://127.0.0.1:3001';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // `pnpm dev:auth` serves the dev server on 127.0.0.1 (the OIDC redirect URIs are registered for
  // that host). Next 16 blocks dev-only resources such as /_next/hmr from any origin it does not
  // recognise, which stops hydration and leaves every page on "Loading…". Development only.
  allowedDevOrigins: ['127.0.0.1'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiBaseUrl}/api/:path*` }];
  },
};

export default nextConfig;
