import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';

export type NodeEnv = 'development' | 'test' | 'production';
export type SmsProviderName = 'console' | 'africastalking';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface RateLimitConfig {
  globalPerMinute: number;
  otpRequestPerPhonePerHour: number;
  otpRequestPerIpPerHour: number;
  otpVerifyPerPhonePer15Min: number;
  otpVerifyPerIpPer15Min: number;
  searchPerMinute: number;
  profileViewPerMinute: number;
  reportsPerDay: number;
  accessRequestsPerDay: number;
  uploadsPerHour: number;
  exportsPerDay: number;
  statusChangesPerHour: number;
}

export interface AppConfig {
  nodeEnv: NodeEnv;
  isProduction: boolean;
  port: number;
  webOrigins: string[];
  databaseUrl: string;
  /** Separate database for integration tests. Required outside production, null in production. */
  testDatabaseUrl: string | null;
  redisUrl: string;
  otp: {
    hmacSecret: string;
    ttlSeconds: number;
    maxAttempts: number;
  };
  encryption: {
    /** keyId -> 32-byte AES-256 key */
    keys: Map<string, Buffer>;
    activeKeyId: string;
  };
  sms: {
    provider: SmsProviderName;
    atApiKey: string | null;
    atUsername: string | null;
    atSenderId: string | null;
  };
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKey: string;
    secretKey: string;
    forcePathStyle: boolean;
    signedUrlTtlSeconds: number;
  };
  session: {
    idleTimeoutSeconds: number;
    absoluteTimeoutSeconds: number;
  };
  deletion: {
    gracePeriodDays: number;
  };
  policyVersion: string;
  trustProxyHops: number;
  logLevel: LogLevel;
  rateLimits: RateLimitConfig;
  scraping: {
    searchMaxPageDepth: number;
    searchPageSize: number;
    dailySearchCapPerUser: number;
    dailySearchCapPerIp: number;
    dailyProfileViewCapPerUser: number;
    dailyProfileViewCapPerIp: number;
  };
}

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

/**
 * Loads `.env` files for local development. Real environment variables always
 * win; in production no `.env` file is read at all.
 */
function loadLocalEnvFiles(): void {
  if (process.env.NODE_ENV === 'production') return;
  if (process.env.ENV_FILE) {
    loadDotenv({ path: process.env.ENV_FILE, override: false, quiet: true });
    return;
  }
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../../.env'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      loadDotenv({ path: file, override: false, quiet: true });
    }
  }
}

class EnvReader {
  public readonly issues: string[] = [];

  constructor(private readonly env: NodeJS.ProcessEnv) {}

  private raw(name: string): string | undefined {
    const value = this.env[name];
    if (value === undefined || value.trim() === '') {
      this.issues.push(`${name} is required but missing`);
      return undefined;
    }
    return value.trim();
  }

  str(name: string, opts: { min?: number; max?: number } = {}): string {
    const value = this.raw(name);
    if (value === undefined) return '';
    if (opts.min !== undefined && value.length < opts.min) {
      this.issues.push(`${name} must be at least ${opts.min} characters long`);
    }
    if (opts.max !== undefined && value.length > opts.max) {
      this.issues.push(`${name} must be at most ${opts.max} characters long`);
    }
    return value;
  }

  secret(name: string, opts: { min: number }): string {
    const value = this.raw(name);
    if (value === undefined) return '';
    if (value.length < opts.min) {
      this.issues.push(`${name} must be at least ${opts.min} characters long`);
    }
    return value;
  }

  optional(name: string): string | null {
    const value = this.env[name];
    if (value === undefined || value.trim() === '') return null;
    return value.trim();
  }

  int(name: string, min: number, max: number): number {
    const raw = this.raw(name);
    if (raw === undefined) return min;
    if (!/^\d+$/.test(raw)) {
      this.issues.push(`${name} must be a whole number`);
      return min;
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      this.issues.push(`${name} must be between ${min} and ${max}`);
      return min;
    }
    return value;
  }

  bool(name: string): boolean {
    const raw = this.raw(name);
    if (raw === undefined) return false;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    this.issues.push(`${name} must be "true" or "false"`);
    return false;
  }

  oneOf<T extends string>(name: string, allowed: readonly T[]): T {
    const raw = this.raw(name);
    if (raw === undefined) return allowed[0] as T;
    if (!allowed.includes(raw as T)) {
      this.issues.push(`${name} must be one of: ${allowed.join(', ')}`);
      return allowed[0] as T;
    }
    return raw as T;
  }

  url(name: string, opts: { requireHttps: boolean }): string {
    const raw = this.raw(name);
    if (raw === undefined) return '';
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      this.issues.push(`${name} must be a valid absolute URL`);
      return raw;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      this.issues.push(`${name} must use http or https`);
    }
    if (opts.requireHttps && parsed.protocol !== 'https:') {
      this.issues.push(`${name} must use https in production`);
    }
    return raw;
  }

  originList(name: string, opts: { requireHttps: boolean }): string[] {
    const raw = this.raw(name);
    if (raw === undefined) return [];
    const origins: string[] = [];
    for (const part of raw.split(',')) {
      const candidate = part.trim();
      if (!candidate) continue;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          this.issues.push(`${name} entry "${candidate}" must use http or https`);
          continue;
        }
        if (opts.requireHttps && parsed.protocol !== 'https:') {
          this.issues.push(`${name} entry "${candidate}" must use https in production`);
        }
        if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username) {
          this.issues.push(`${name} entry "${candidate}" must be a bare origin (scheme, host and optional port)`);
          continue;
        }
        origins.push(parsed.origin);
      } catch {
        this.issues.push(`${name} entry "${candidate}" is not a valid URL`);
      }
    }
    if (origins.length === 0) {
      this.issues.push(`${name} must contain at least one origin`);
    }
    return origins;
  }

  connectionUrl(name: string, protocols: readonly string[]): string {
    const raw = this.raw(name);
    if (raw === undefined) return '';
    try {
      const parsed = new URL(raw);
      if (!protocols.includes(parsed.protocol)) {
        this.issues.push(`${name} must use one of these protocols: ${protocols.join(', ')}`);
      }
    } catch {
      this.issues.push(`${name} must be a valid connection URL`);
    }
    return raw;
  }

  encryptionKeys(keysName: string, activeName: string): { keys: Map<string, Buffer>; activeKeyId: string } {
    const keys = new Map<string, Buffer>();
    const rawKeys = this.raw(keysName);
    const activeKeyId = this.raw(activeName);
    if (rawKeys) {
      for (const entry of rawKeys.split(',')) {
        const trimmed = entry.trim();
        if (!trimmed) continue;
        const sep = trimmed.indexOf(':');
        if (sep <= 0) {
          this.issues.push(`${keysName} entries must look like keyId:base64key`);
          continue;
        }
        const keyId = trimmed.slice(0, sep).trim();
        const keyB64 = trimmed.slice(sep + 1).trim();
        if (!/^[A-Za-z0-9_-]{1,24}$/.test(keyId)) {
          this.issues.push(`${keysName} key id "${keyId}" may only contain letters, digits, "_" and "-" (max 24 chars)`);
          continue;
        }
        const key = Buffer.from(keyB64, 'base64');
        if (key.length !== 32) {
          this.issues.push(`${keysName} key "${keyId}" must decode to exactly 32 bytes (AES-256)`);
          continue;
        }
        if (keys.has(keyId)) {
          this.issues.push(`${keysName} contains duplicate key id "${keyId}"`);
          continue;
        }
        keys.set(keyId, key);
      }
    }
    if (activeKeyId && !keys.has(activeKeyId)) {
      this.issues.push(`${activeName} ("${activeKeyId}") must match one of the key ids in ${keysName}`);
    }
    if (!activeKeyId) {
      this.issues.push(`${activeName} is required`);
    }
    return { keys, activeKeyId: activeKeyId ?? '' };
  }
}

export function buildConfig(env: NodeJS.ProcessEnv): AppConfig {
  const reader = new EnvReader(env);
  const nodeEnv = reader.oneOf<NodeEnv>('NODE_ENV', ['development', 'test', 'production']);
  const isProduction = nodeEnv === 'production';

  const port = reader.int('API_PORT', 1, 65535);
  const webOrigins = reader.originList('WEB_ORIGIN', { requireHttps: isProduction });
  const databaseUrl = reader.connectionUrl('DATABASE_URL', ['postgresql:', 'postgres:']);
  if (isProduction && !/sslmode=(require|verify-ca|verify-full)/.test(databaseUrl)) {
    reader.issues.push('DATABASE_URL must enable TLS (sslmode=require or stricter) in production');
  }
  let testDatabaseUrl: string | null = null;
  if (!isProduction) {
    testDatabaseUrl = reader.connectionUrl('TEST_DATABASE_URL', ['postgresql:', 'postgres:']);
    if (nodeEnv === 'test' && testDatabaseUrl) {
      // Jest points DATABASE_URL at the test database so the app reads/writes
      // only `_test` data. Outside tests the two URLs must be different so the
      // test suite can never be aimed at the development database.
      try {
        const testName = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
        if (!/^[A-Za-z0-9_]+_test$/.test(testName)) {
          reader.issues.push('TEST_DATABASE_URL must point to a database whose name ends with "_test"');
        }
      } catch {
        // Invalid URLs are reported by connectionUrl above.
      }
    }
    if (nodeEnv !== 'test' && testDatabaseUrl && databaseUrl) {
      try {
        const testUrl = new URL(testDatabaseUrl);
        const appUrl = new URL(databaseUrl);
        if (
          testUrl.hostname === appUrl.hostname &&
          (testUrl.port || '5432') === (appUrl.port || '5432') &&
          testUrl.pathname === appUrl.pathname
        ) {
          reader.issues.push('TEST_DATABASE_URL must point to a different database than DATABASE_URL');
        }
      } catch {
        // Invalid URLs are reported by connectionUrl above.
      }
    }
  }
  const redisUrl = reader.connectionUrl('REDIS_URL', ['redis:', 'rediss:']);
  if (isProduction && !redisUrl.startsWith('rediss://')) {
    reader.issues.push('REDIS_URL must use rediss:// (TLS) in production');
  }

  const otp = {
    hmacSecret: reader.secret('OTP_HMAC_SECRET', { min: 32 }),
    ttlSeconds: reader.int('OTP_TTL_SECONDS', 60, 900),
    maxAttempts: reader.int('OTP_MAX_ATTEMPTS', 1, 10),
  };

  const encryption = reader.encryptionKeys('DATA_ENCRYPTION_KEYS', 'DATA_ENCRYPTION_ACTIVE_KEY_ID');

  const smsProvider = reader.oneOf<SmsProviderName>('SMS_PROVIDER', ['console', 'africastalking']);
  let atApiKey: string | null = null;
  let atUsername: string | null = null;
  let atSenderId: string | null = null;
  if (smsProvider === 'console' && isProduction) {
    reader.issues.push('SMS_PROVIDER=console is not allowed when NODE_ENV=production (use africastalking)');
  }
  if (smsProvider === 'africastalking') {
    atApiKey = reader.secret('AFRICASTALKING_API_KEY', { min: 8 });
    atUsername = reader.str('AFRICASTALKING_USERNAME', { min: 2, max: 64 });
    atSenderId = reader.optional('AFRICASTALKING_SENDER_ID');
  }

  const s3 = {
    endpoint: reader.url('S3_ENDPOINT', { requireHttps: isProduction }),
    region: reader.str('S3_REGION', { min: 1, max: 64 }),
    bucket: reader.str('S3_BUCKET', { min: 3, max: 63 }),
    accessKey: reader.str('S3_ACCESS_KEY', { min: 3, max: 128 }),
    secretKey: reader.secret('S3_SECRET_KEY', { min: 8 }),
    forcePathStyle: reader.bool('S3_FORCE_PATH_STYLE'),
    signedUrlTtlSeconds: reader.int('S3_SIGNED_URL_TTL_SECONDS', 60, 3600),
  };
  if (s3.bucket && !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(s3.bucket)) {
    reader.issues.push('S3_BUCKET must be a valid lowercase bucket name');
  }

  const session = {
    idleTimeoutSeconds: reader.int('SESSION_IDLE_TIMEOUT_SECONDS', 60, 86400),
    absoluteTimeoutSeconds: reader.int('SESSION_ABSOLUTE_TIMEOUT_SECONDS', 300, 604800),
  };
  if (session.absoluteTimeoutSeconds <= session.idleTimeoutSeconds) {
    reader.issues.push('SESSION_ABSOLUTE_TIMEOUT_SECONDS must be greater than SESSION_IDLE_TIMEOUT_SECONDS');
  }

  const deletion = {
    gracePeriodDays: reader.int('DELETION_GRACE_PERIOD_DAYS', 0, 365),
  };

  const policyVersion = reader.str('POLICY_VERSION', { min: 1, max: 32 });
  const trustProxyHops = reader.int('TRUST_PROXY_HOPS', 0, 10);
  const logLevel = reader.oneOf<LogLevel>('LOG_LEVEL', ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

  const rateLimits: RateLimitConfig = {
    globalPerMinute: reader.int('RATE_LIMIT_GLOBAL_PER_MINUTE', 1, 100000),
    otpRequestPerPhonePerHour: reader.int('RATE_LIMIT_OTP_REQUEST_PER_PHONE_PER_HOUR', 1, 1000),
    otpRequestPerIpPerHour: reader.int('RATE_LIMIT_OTP_REQUEST_PER_IP_PER_HOUR', 1, 10000),
    otpVerifyPerPhonePer15Min: reader.int('RATE_LIMIT_OTP_VERIFY_PER_PHONE_PER_15_MIN', 1, 1000),
    otpVerifyPerIpPer15Min: reader.int('RATE_LIMIT_OTP_VERIFY_PER_IP_PER_15_MIN', 1, 10000),
    searchPerMinute: reader.int('RATE_LIMIT_SEARCH_PER_MINUTE', 1, 10000),
    profileViewPerMinute: reader.int('RATE_LIMIT_PROFILE_VIEW_PER_MINUTE', 1, 10000),
    reportsPerDay: reader.int('RATE_LIMIT_REPORTS_PER_DAY', 1, 1000),
    accessRequestsPerDay: reader.int('RATE_LIMIT_ACCESS_REQUESTS_PER_DAY', 1, 1000),
    uploadsPerHour: reader.int('RATE_LIMIT_UPLOADS_PER_HOUR', 1, 1000),
    exportsPerDay: reader.int('RATE_LIMIT_EXPORTS_PER_DAY', 1, 100),
    statusChangesPerHour: reader.int('RATE_LIMIT_STATUS_CHANGES_PER_HOUR', 1, 1000),
  };

  const scraping = {
    searchMaxPageDepth: reader.int('SEARCH_MAX_PAGE_DEPTH', 1, 100),
    searchPageSize: reader.int('SEARCH_PAGE_SIZE', 1, 50),
    dailySearchCapPerUser: reader.int('DAILY_SEARCH_CAP_PER_USER', 1, 100000),
    dailySearchCapPerIp: reader.int('DAILY_SEARCH_CAP_PER_IP', 1, 100000),
    dailyProfileViewCapPerUser: reader.int('DAILY_PROFILE_VIEW_CAP_PER_USER', 1, 100000),
    dailyProfileViewCapPerIp: reader.int('DAILY_PROFILE_VIEW_CAP_PER_IP', 1, 100000),
  };

  if (reader.issues.length > 0) {
    throw new EnvValidationError(reader.issues);
  }

  return {
    nodeEnv,
    isProduction,
    port,
    webOrigins: Array.from(new Set(webOrigins)),
    databaseUrl,
    testDatabaseUrl,
    redisUrl,
    otp,
    encryption,
    sms: { provider: smsProvider, atApiKey, atUsername, atSenderId },
    s3,
    session,
    deletion,
    policyVersion,
    trustProxyHops,
    logLevel,
    rateLimits,
    scraping,
  };
}

let cached: AppConfig | null = null;

/** Loads `.env` (non-production only) and validates the environment once. */
export function loadConfig(): AppConfig {
  if (cached) return cached;
  loadLocalEnvFiles();
  cached = buildConfig(process.env);
  return cached;
}

/** Test helper: forget the cached configuration after mutating process.env. */
export function resetConfigCache(): void {
  cached = null;
}
