import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Opaque, tamper-evident cursor tokens for keyset pagination. A cursor is
 * base64url(JSON payload) + "." + base64url(HMAC-SHA256). Callers that need
 * integer offsets (audit log) use a separate trivial encoder.
 */
export function encodeCursor(payload: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', `cursor:v1:${secret}`).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function decodeCursor<T>(cursor: string, secret: string): T | null {
  const dot = cursor.indexOf('.');
  if (dot <= 0 || dot !== cursor.lastIndexOf('.') || cursor.length > 512) return null;
  const body = cursor.slice(0, dot);
  const signature = cursor.slice(dot + 1);
  const expected = createHmac('sha256', `cursor:v1:${secret}`)
    .update(body)
    .digest('base64url');
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0 || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function encodeIntCursor(id: bigint | number): string {
  return Buffer.from(String(id), 'utf8').toString('base64url');
}

export function decodeIntCursor(cursor: string): bigint | null {
  if (!/^[A-Za-z0-9_-]{1,24}$/.test(cursor)) return null;
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!/^\d{1,19}$/.test(raw)) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}
