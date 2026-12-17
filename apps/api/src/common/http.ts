import type { Request, Response } from 'express';
import { CSRF_COOKIE_BASE, CSRF_COOKIE_PROD, CSRF_HEADER, SESSION_COOKIE_BASE, SESSION_COOKIE_PROD } from '@george/shared';
import type { AppConfig } from '../config/env';
import type { AuthUser } from './context';

export type AppRequest = Request & {
  requestId?: string;
  /** Keyed hash of the client address, set by RequestContextMiddleware. */
  ipHash?: string;
  user?: AuthUser | null;
  /** Raw opaque session token from the cookie (only used to revoke on logout). */
  sessionToken?: string | null;
};

export type AppResponse = Response;

export interface CookieNames {
  session: string;
  csrf: string;
}

export function cookieNames(config: AppConfig): CookieNames {
  return config.isProduction
    ? { session: SESSION_COOKIE_PROD, csrf: CSRF_COOKIE_PROD }
    : { session: SESSION_COOKIE_BASE, csrf: CSRF_COOKIE_BASE };
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(value);
    } catch {
      result[name] = value;
    }
  }
  return result;
}

export interface CookieOptions {
  httpOnly: boolean;
  maxAgeSeconds?: number;
}

/**
 * Sets a host-only cookie (no Domain attribute) with Path=/. In production
 * every cookie is Secure and named with the __Host- prefix.
 */
export function setCookie(
  res: AppResponse,
  config: AppConfig,
  name: string,
  value: string,
  options: CookieOptions,
): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `SameSite=Lax`,
    options.httpOnly ? 'HttpOnly' : '',
    config.isProduction ? 'Secure' : '',
    options.maxAgeSeconds !== undefined ? `Max-Age=${options.maxAgeSeconds}` : '',
  ].filter(Boolean);
  const existing = res.getHeader('Set-Cookie');
  const cookie = parts.join('; ');
  if (existing === undefined) {
    res.setHeader('Set-Cookie', [cookie]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookie]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookie]);
  }
}

export function clearCookie(res: AppResponse, config: AppConfig, name: string): void {
  const parts = [
    `${name}=`,
    'Path=/',
    'SameSite=Lax',
    'HttpOnly',
    config.isProduction ? 'Secure' : '',
    'Max-Age=0',
  ].filter(Boolean);
  const existing = res.getHeader('Set-Cookie');
  const cookie = parts.join('; ');
  if (existing === undefined) {
    res.setHeader('Set-Cookie', [cookie]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookie]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookie]);
  }
}

export { CSRF_HEADER };
