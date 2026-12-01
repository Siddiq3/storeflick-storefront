import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dev = process.env.NODE_ENV !== 'production';

/**
 * `connect-src 'self'` is the "no browser-side API calls" rule enforced by the browser: a script on a store page
 * cannot reach the StoreFlick API (or anywhere else); it can only call this storefront's own `/api/*`. Images may come
 * from any https host because product images are served from the CDN and the CDN's address is not known here.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // A local CDN in development is plain http; production images are https only.
  `img-src 'self' data: blob: https:${dev ? ' http:' : ''}`,
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // `next dev` only: stores are served on <slug>.lvh.me locally, and dev scripts are refused to any other origin.
  allowedDevOrigins: ['*.lvh.me'],
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'geolocation=(), microphone=(), camera=()' },
        ],
      },
      // Shopper-specific and secret-bearing pages: never cached, never indexed, and an order link's token is never
      // sent on as a Referer.
      {
        source: '/order/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        source: '/(cart|checkout|api)/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/(cart|checkout)',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
};

export default nextConfig;
