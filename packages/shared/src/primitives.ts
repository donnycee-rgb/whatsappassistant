import type { ContactType } from './constants';

/**
 * Normalises a Kenyan mobile number to E.164 (+2541xxxxxxxx or +2547xxxxxxxx).
 * Accepts 07XXXXXXXX, 01XXXXXXXX, 2547XXXXXXXX, +2547XXXXXXXX, with spaces,
 * dashes, dots or parentheses. Returns null when the number is not a valid
 * Kenyan mobile number.
 */
export function normalizeKenyanPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  const match = /^(?:\+?254|0)([17]\d{8})$/.exec(cleaned);
  if (!match) return null;
  return `+254${match[1]}`;
}

export function isKenyanE164(value: string): boolean {
  return /^\+254[17]\d{8}$/.test(value);
}

/**
 * Masks a phone number for logs and non-owner displays.
 * Example: +254712345678 -> +2547****678
 */
export function maskPhone(e164: string): string {
  if (e164.length < 9) return '****';
  return `${e164.slice(0, 6)}****${e164.slice(-3)}`;
}

export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidHandle(handle: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/.test(handle);
}

export function normalizeEmail(raw: string): string | null {
  const value = raw.trim();
  if (value.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return null;
  return value;
}

/**
 * Accepts only absolute http(s) URLs without embedded credentials and with a
 * dotted hostname. Returns a normalised URL string, or null when invalid.
 */
export function normalizeWebUrl(raw: string): string | null {
  const value = raw.trim();
  if (value.length < 8 || value.length > 300) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes('.') || url.hostname.length > 253) return null;
  return url.toString();
}

/** Validates and normalises a contact value according to its type. */
export function normalizeContactValue(type: ContactType, raw: string): string | null {
  switch (type) {
    case 'PHONE':
    case 'WHATSAPP':
      return normalizeKenyanPhone(raw);
    case 'EMAIL':
      return normalizeEmail(raw);
    case 'WEBSITE':
    case 'SOCIAL':
      return normalizeWebUrl(raw);
    default:
      return null;
  }
}

/** Collapses whitespace and trims. Used for plain-text fields before storage. */
export function cleanPlainText(raw: string): string {
  return raw.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

/** Normalises a list of service/skill tags: trimmed, non-empty, de-duplicated. */
export function cleanTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const value = tag.replace(/\s+/g, ' ').trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/** Builds an anonymised initials string for avatar fallbacks. */
export function initialsFor(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1] ?? '') : '';
  const letters = `${Array.from(first)[0] ?? ''}${Array.from(last)[0] ?? ''}`.toUpperCase();
  return letters || '?';
}
