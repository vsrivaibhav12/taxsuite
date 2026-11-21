import type { NextConfig } from 'next';

/**
 * The browser only talks to this origin; cookies and upload/download streams are
 * proxied to the API so the session cookie stays first-party during local use.
 */
const apiBaseUrl = process.env.API_BASE_URL ?? 'http://127.0.0.1:3001';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiBaseUrl}/api/:path*` }];
  },
};

export default nextConfig;
