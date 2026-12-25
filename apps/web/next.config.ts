import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@tichsan/api-client', '@tichsan/types', '@tichsan/ui', '@tichsan/utils'],
  async rewrites() {
    if (process.env.VERCEL === '1') return [];
    return [{ source: '/api/:path*', destination: (process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000') + '/api/:path*' }];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
      ],
    }];
  },
};

export default config;
