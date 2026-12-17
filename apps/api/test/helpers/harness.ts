import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { normalizeKenyanPhone, type AuthSessionResponse } from '@george/shared';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { loadConfig, resetConfigCache } from '../../src/config/env';
import { PrismaService } from '../../src/infra/prisma.service';
import { QueueService as AppQueueService, type JobName } from '../../src/infra/queue.service';
import { SMS_PROVIDER, type SmsProvider } from '../../src/infra/sms/sms.provider';
import { StorageService } from '../../src/infra/storage.service';

export const WEB_ORIGIN = 'http://localhost:3000';

/** Captures OTPs instead of logging or sending them. */
export class CaptureSms implements SmsProvider {
  readonly name = 'capture';
  private readonly codes = new Map<string, string[]>();

  async sendOtp(phoneE164: string, code: string): Promise<void> {
    const existing = this.codes.get(phoneE164) ?? [];
    existing.push(code);
    this.codes.set(phoneE164, existing);
  }

  last(phoneE164: string): string | null {
    const existing = this.codes.get(phoneE164);
    return existing && existing.length > 0 ? (existing[existing.length - 1] ?? null) : null;
  }

  clear(): void {
    this.codes.clear();
  }
}

/** In-memory stand-in for private object storage (MinIO/S3 in production). */
export class InMemoryStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async putObject(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body, contentType });
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async signedGetUrl(key: string): Promise<string | null> {
    if (!this.objects.has(key)) return null;
    return `https://storage.test/${encodeURIComponent(key)}?sig=test`;
  }
}

export interface QueuedJob {
  name: JobName;
  jobName: string;
  data: unknown;
  options?: unknown;
}

/** Records queued jobs instead of talking to BullMQ. */
export class RecordingQueue {
  readonly jobs: QueuedJob[] = [];

  async add(name: JobName, jobName: string, data: unknown, options?: unknown): Promise<void> {
    this.jobs.push({ name, jobName, data, options });
  }

  async onModuleDestroy(): Promise<void> {
    // Nothing to close.
  }
}

export interface ApiResponse<T = unknown> {
  status: number;
  body: T;
  text: string;
  headers: Headers;
  setCookies: string[];
}

export interface RequestOptions {
  headers?: Record<string, string>;
  /** Set to false to omit the CSRF header (for negative tests). */
  csrf?: boolean;
  /** Override the Origin header; null omits it entirely. */
  origin?: string | null;
  /** Override the CSRF header token (for negative tests). */
  csrfToken?: string;
}

function parseSetCookie(raw: string): { name: string; value: string; attrs: string[] } | null {
  const parts = raw.split(';');
  const first = parts[0];
  if (!first) return null;
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  return {
    name: first.slice(0, eq).trim(),
    value: first.slice(eq + 1).trim(),
    attrs: parts.slice(1).map((part) => part.trim().toLowerCase()),
  };
}

/**
 * Minimal cookie-aware HTTP client over fetch. Implements exactly what the web
 * app does: persistent cookies plus double-submit CSRF (cookie + header).
 */
export class ApiClient {
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly baseUrl: string,
    private readonly defaultOrigin: string = WEB_ORIGIN,
  ) {}

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  clearCookies(): void {
    this.cookies.clear();
  }

  private storeCookies(res: Response): void {
    for (const raw of res.headers.getSetCookie()) {
      const parsed = parseSetCookie(raw);
      if (!parsed) continue;
      const expired = parsed.attrs.includes('max-age=0') || parsed.value === '';
      if (expired) this.cookies.delete(parsed.name);
      else this.cookies.set(parsed.name, parsed.value);
    }
  }

  async request<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    options: RequestOptions = {},
  ): Promise<ApiResponse<T>> {
    const mutating = method !== 'GET';
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.origin !== null) headers.Origin = options.origin ?? this.defaultOrigin;

    if (mutating && options.csrf !== false) {
      let token = this.cookies.get('csrf');
      if (!token) {
        await this.request('GET', '/api/v1/auth/csrf');
        token = this.cookies.get('csrf');
      }
      headers['x-csrf-token'] = options.csrfToken ?? token ?? '';
    }

    if (this.cookies.size > 0) {
      headers.Cookie = Array.from(this.cookies.entries())
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
    }

    let payload: string | FormData | undefined;
    if (body !== undefined) {
      if (body instanceof FormData) {
        payload = body;
      } else {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
    }

    const res = await fetch(`${this.baseUrl}${path}`, { method, headers, body: payload });
    this.storeCookies(res);
    const text = await res.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    return {
      status: res.status,
      body: parsed as T,
      text,
      headers: res.headers,
      setCookies: res.headers.getSetCookie(),
    };
  }

  get<T = unknown>(path: string, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('POST', path, body ?? {}, options);
  }

  put<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('PUT', path, body ?? {}, options);
  }

  delete<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('DELETE', path, body, options);
  }
}

export interface TestApp {
  app: INestApplication;
  baseUrl: string;
  prisma: PrismaService;
  sms: CaptureSms;
  storage: InMemoryStorage;
  queue: RecordingQueue;
  client(): ApiClient;
  close(): Promise<void>;
}

export type EnvOverrides = Record<string, string | undefined>;

/**
 * Boots the real AppModule against the test database with deterministic
 * capture providers for SMS, object storage and the job queue. Environment
 * overrides are applied before config validation and restored on close.
 */
export async function createTestApp(overrides: EnvOverrides = {}): Promise<TestApp> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetConfigCache();

  const sms = new CaptureSms();
  const storage = new InMemoryStorage();
  const queue = new RecordingQueue();

  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SMS_PROVIDER)
      .useValue(sms)
      .overrideProvider(StorageService)
      .useValue(storage)
      .overrideProvider(AppQueueService)
      .useValue(queue)
      .compile();

    const app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app, loadConfig());
    await app.listen(0, '127.0.0.1');
    const baseUrl = await app.getUrl();

    const prisma = app.get(PrismaService);

    return {
      app,
      baseUrl,
      prisma,
      sms,
      storage,
      queue,
      client: () => new ApiClient(baseUrl),
      close: async () => {
        await app.close();
        for (const [key, value] of previous.entries()) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
        resetConfigCache();
      },
    };
  } catch (error) {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetConfigCache();
    throw error;
  }
}

/**
 * Empties every mutable table while keeping lookup tables and the append-only
 * audit log intact. Refuses to run against anything but the `_test` database.
 */
export async function resetDb(prisma: PrismaService): Promise<void> {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to reset non-test database "${dbName}"`);
  }
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      users,
      sessions,
      otp_challenges,
      consent_records,
      profiles,
      profile_organisations,
      profile_contacts,
      profile_status_updates,
      access_requests,
      blocks,
      reports,
      business_members,
      business_invites,
      business_customers
    RESTART IDENTITY CASCADE
  `);
}

export function requirePhone(raw: string): string {
  const normalized = normalizeKenyanPhone(raw);
  if (!normalized) throw new Error(`Test phone must be a valid Kenyan number: ${raw}`);
  return normalized;
}

/** Runs the full OTP sign-in (or sign-up) flow for a fresh client. */
export async function signIn(
  client: ApiClient,
  sms: CaptureSms,
  phone: string,
): Promise<{ userId: string; code: string }> {
  const normalized = requirePhone(phone);
  const requested = await client.post('/api/v1/auth/request-otp', { phone });
  if (requested.status !== 200) {
    throw new Error(`request-otp failed (${requested.status}): ${requested.text}`);
  }
  const code = sms.last(normalized);
  if (!code) throw new Error(`No OTP captured for ${normalized}`);
  const verified = await client.post<AuthSessionResponse>('/api/v1/auth/verify-otp', { phone, code });
  if (verified.status !== 200) {
    throw new Error(`verify-otp failed (${verified.status}): ${verified.text}`);
  }
  return { userId: verified.body.user.id, code };
}

/** Signs in and creates the profile, returning the profile id. */
export async function createProfile(
  client: ApiClient,
  sms: CaptureSms,
  phone: string,
  input: {
    handle: string;
    displayName: string;
    type?: 'PERSON' | 'BUSINESS';
    occupationId?: string | null;
    countyId?: string | null;
  },
): Promise<{ userId: string; profileId: string }> {
  const { userId } = await signIn(client, sms, phone);
  const created = await client.post<{ id: string }>('/api/v1/profiles', {
    type: input.type ?? 'PERSON',
    handle: input.handle,
    displayName: input.displayName,
    occupationId: input.occupationId ?? null,
    countyId: input.countyId ?? null,
  });
  if (created.status !== 201) {
    throw new Error(`createProfile failed (${created.status}): ${created.text}`);
  }
  return { userId, profileId: created.body.id };
}

export interface LookupIds {
  nairobiCountyId: string;
  kisumuCountyId: string;
  tailorOccupationId: string;
  electricianOccupationId: string;
  reportReasonId: string;
  statusPresetId: string;
  orgTypeId: string;
}

/** Reads lookup ids through the public API so tests depend on seeded data only lightly. */
export async function loadLookupIds(client: ApiClient): Promise<LookupIds> {
  const res = await client.get<{
    counties: { id: string; code: number }[];
    occupations: { id: string; name: string }[];
    reportReasons: { id: string; code: string }[];
    statusPresets: { id: string; code: string }[];
    organisationTypes: { id: string; name: string }[];
  }>('/api/v1/lookups');
  if (res.status !== 200) throw new Error(`lookups failed: ${res.status} ${res.text}`);
  const county = (code: number): string => {
    const found = res.body.counties.find((item) => item.code === code);
    if (!found) throw new Error(`Missing county code ${code}`);
    return found.id;
  };
  const occupation = (needle: string): string => {
    const found = res.body.occupations.find((item) => item.name.toLowerCase().includes(needle));
    if (!found) throw new Error(`Missing occupation matching ${needle}`);
    return found.id;
  };
  const reason = res.body.reportReasons[0];
  const preset = res.body.statusPresets[0];
  const orgType = res.body.organisationTypes[0];
  if (!reason || !preset || !orgType) throw new Error('Lookup tables are not seeded');
  return {
    nairobiCountyId: county(47),
    kisumuCountyId: county(42),
    tailorOccupationId: occupation('tailor'),
    electricianOccupationId: occupation('electric'),
    reportReasonId: reason.id,
    statusPresetId: preset.id,
    orgTypeId: orgType.id,
  };
}

export function errorCode(body: unknown): string | undefined {
  if (body && typeof body === 'object' && 'error' in body) {
    const error = (body as { error?: unknown }).error;
    if (error && typeof error === 'object' && 'code' in error) {
      const code = (error as { code?: unknown }).code;
      if (typeof code === 'string') return code;
    }
  }
  return undefined;
}

export { loadConfig };
