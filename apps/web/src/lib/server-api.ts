/** Internal API origin used for server-side rendering fetches. */
const SERVER_API_BASE = (
  process.env.API_INTERNAL_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  'http://localhost:4000'
).replace(/\/+$/, '');

export class ServerApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ServerApiError';
  }
}

/**
 * Anonymous server-side fetch used for SSR of public pages. Returns null on
 * 404 and throws ServerApiError for other unexpected statuses.
 */
export async function serverGetOptional<T>(path: string): Promise<T | null> {
  const response = await fetch(`${SERVER_API_BASE}/api/v1${path}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    throw new ServerApiError(response.status, body?.error?.code ?? 'UPSTREAM_ERROR');
  }
  return (await response.json()) as T;
}

/** Fetch that distinguishes "not found" (null) from "temporarily unavailable" (throws). */
export async function serverGetOrThrow<T>(path: string): Promise<T> {
  const result = await serverGetOptional<T>(path);
  if (result === null) throw new ServerApiError(404, 'NOT_FOUND');
  return result;
}
