import createMiddleware from 'next-intl/middleware';
import { NextRequest } from 'next/server';
import { routing } from './i18n/routing';

const intlMiddleware = createMiddleware(routing);
const isDev = process.env.NODE_ENV !== 'production';
const apiOrigin = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const mediaOrigin = process.env.NEXT_PUBLIC_MEDIA_ORIGIN ?? '';
const devSockets = isDev ? ['ws://localhost:3000', 'ws://127.0.0.1:3000'] : [];

/**
 * Builds the per-request Content-Security-Policy. Scripts are locked to the
 * per-request nonce (plus strict-dynamic so Next's own chunks can load);
 * there is no 'unsafe-inline' in script-src. Next.js reads the nonce from the
 * CSP request header and applies it to its own script tags.
 */
function buildCsp(nonce: string): string {
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])].join(' ');
  const connectSrc = ["'self'", apiOrigin, ...devSockets].join(' ');
  const imgSrc = ["'self'", 'data:', 'blob:', apiOrigin, mediaOrigin].filter(Boolean).join(' ');
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgSrc}`,
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

export default function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = intlMiddleware(new NextRequest(request, { headers: requestHeaders }));

  response.headers.set('Content-Security-Policy', csp);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Permissions-Policy',
    'geolocation=(), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()',
  );
  if (!isDev) {
    response.headers.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  return response;
}

export const config = {
  // Everything except API routes and static assets.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
