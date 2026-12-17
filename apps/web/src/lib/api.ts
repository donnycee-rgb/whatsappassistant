/**
 * Browser-side API client.
 *
 * - Sends the session cookie (credentials: 'include').
 * - Adds the CSRF double-submit header to every state-changing request,
 *   fetching a token from /auth/csrf first when the cookie is missing.
 * - Turns error envelopes into ApiError so UI copy can map error codes to
 *   translated messages (never shows raw server text).
 */

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

export interface ApiErrorEnvelope {
  error: {
    code: string;
    requestId: string;
    fields?: Record<string, string>;
  };
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId: string;
  readonly fields: Record<string, string>;

  constructor(status: number, code: string, requestId: string, fields?: Record<string, string>) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fields = fields ?? {};
  }
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

/** The CSRF cookie is the non-HttpOnly `csrf` / `__Host-csrf` cookie. */
export function csrfTokenFromCookie(): string | null {
  return readCookie('csrf') ?? readCookie('__Host-csrf');
}

let inflightCsrf: Promise<string> | null = null;

export async function ensureCsrfToken(force = false): Promise<string> {
  const existing = csrfTokenFromCookie();
  if (existing && !force) return existing;
  if (!inflightCsrf) {
    inflightCsrf = fetch(`${API_BASE}/api/v1/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        if (!response.ok) throw new ApiError(response.status, 'CSRF_UNAVAILABLE', '');
        const data = (await response.json()) as { csrfToken?: string };
        return csrfTokenFromCookie() ?? data.csrfToken ?? '';
      })
      .finally(() => {
        inflightCsrf = null;
      });
  }
  return inflightCsrf;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;

  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const mutating = method !== 'GET';
  if (mutating) {
    headers['x-csrf-token'] = await ensureCsrfToken();
  }

  let response = await fetch(`${API_BASE}/api/v1${path}`, {
    method,
    credentials: 'include',
    headers,
    body,
    signal: options.signal,
  });

  // One transparent retry when the CSRF cookie rotated (for example right
  // after sign-in or session rotation).
  if (mutating && response.status === 403) {
    const clone = response.clone();
    const payload = (await clone.json().catch(() => null)) as ApiErrorEnvelope | null;
    if (payload?.error.code === 'CSRF_FAILED') {
      headers['x-csrf-token'] = await ensureCsrfToken(true);
      response = await fetch(`${API_BASE}/api/v1${path}`, {
        method,
        credentials: 'include',
        headers,
        body,
        signal: options.signal,
      });
    }
  }

  if (response.status === 204) return undefined as T;

  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const envelope = payload as ApiErrorEnvelope | null;
    const error = envelope?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'NETWORK_ERROR',
      error?.requestId ?? response.headers.get('x-request-id') ?? '',
      error?.fields,
    );
  }
  return payload as T;
}

/** Extracts a request id from an unknown thrown value for the error reference line. */
export function requestIdOf(error: unknown): string | null {
  if (error instanceof ApiError && error.requestId) return error.requestId;
  return null;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
