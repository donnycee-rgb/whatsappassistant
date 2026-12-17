import { createTestApp, errorCode, resetDb, signIn, type TestApp } from '../helpers/harness';
import { OWNER_HANDLE, setupPublishedOwner } from '../helpers/fixtures';
import { RateLimiterService } from '../../src/infra/rate-limiter.service';
import { RedisService } from '../../src/infra/redis.service';

/**
 * Exercises the real Redis-backed rate limits end to end (bypass disabled,
 * deliberately small windows). Covers minute limits, daily anti-scraping caps
 * and the global per-IP limit.
 */
describe('HTTP rate limiting (Redis counters, bypass disabled)', () => {
  let app: TestApp;
  let limiter: RateLimiterService;
  let redis: RedisService;

  beforeAll(async () => {
    app = await createTestApp({
      RATE_LIMIT_TEST_BYPASS: undefined,
      RATE_LIMIT_GLOBAL_PER_MINUTE: '1000',
      RATE_LIMIT_SEARCH_PER_MINUTE: '100',
      DAILY_SEARCH_CAP_PER_IP: '3',
      DAILY_SEARCH_CAP_PER_USER: '2',
      RATE_LIMIT_PROFILE_VIEW_PER_MINUTE: '2',
      RATE_LIMIT_OTP_REQUEST_PER_PHONE_PER_HOUR: '2',
      RATE_LIMIT_OTP_REQUEST_PER_IP_PER_HOUR: '100',
      RATE_LIMIT_EXPORTS_PER_DAY: '1',
    });
    limiter = app.app.get(RateLimiterService);
    redis = app.app.get(RedisService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await limiter.resetKeys('*');
    await resetDb(app.prisma);
    app.sms.clear();
  });

  it('caps searches per IP per day with 429 DAILY_LIMIT_REACHED and Retry-After', async () => {
    const client = app.client();
    for (let i = 0; i < 3; i += 1) {
      const ok = await client.get('/api/v1/search?q=tailor');
      expect(ok.status).toBe(200);
    }
    const blocked = await client.get('/api/v1/search?q=tailor');
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('DAILY_LIMIT_REACHED');
    const retryAfter = Number(blocked.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(86400);

    // Counters live in Redis under hashed subjects: no raw IPs or phones.
    const keys = await redis.client.keys('rl:*');
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).not.toContain('127.0.0.1');
      expect(key).not.toMatch(/2547\d{8}/);
    }
    expect(keys.some((key) => key.includes('search:search-ip-day:ip:'))).toBe(true);
  });

  it('caps searches per signed-in user per day with 429 DAILY_LIMIT_REACHED', async () => {
    const client = app.client();
    await signIn(client, app.sms, '+254715500001');
    // Signing in legitimately used OTP buckets; reset everything except let the user search.
    await limiter.resetKeys('*');
    for (let i = 0; i < 2; i += 1) {
      const ok = await client.get('/api/v1/search?q=tailor');
      expect(ok.status).toBe(200);
    }
    const blocked = await client.get('/api/v1/search?q=tailor');
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('DAILY_LIMIT_REACHED');
  });

  it('caps profile views per IP per minute with 429 RATE_LIMITED', async () => {
    await setupPublishedOwner(app);
    await limiter.resetKeys('*');
    const client = app.client();
    expect((await client.get(`/api/v1/profiles/${OWNER_HANDLE}`)).status).toBe(200);
    expect((await client.get(`/api/v1/profiles/${OWNER_HANDLE}`)).status).toBe(200);
    const blocked = await client.get(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('RATE_LIMITED');
    const retryAfter = Number(blocked.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('caps OTP requests per phone per hour while other phones are unaffected', async () => {
    const client = app.client();
    const phoneA = '+254715500002';
    const phoneB = '+254715500003';
    expect((await client.post('/api/v1/auth/request-otp', { phone: phoneA })).status).toBe(200);
    expect((await client.post('/api/v1/auth/request-otp', { phone: phoneA })).status).toBe(200);
    const blocked = await client.post('/api/v1/auth/request-otp', { phone: phoneA });
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('RATE_LIMITED');
    expect(app.sms.last(phoneA)).toBeTruthy();
    // Local format normalizes to the same phone bucket.
    const blockedLocal = await client.post('/api/v1/auth/request-otp', { phone: '0715 500 002' });
    expect(blockedLocal.status).toBe(429);

    const otherPhone = await client.post('/api/v1/auth/request-otp', { phone: phoneB });
    expect(otherPhone.status).toBe(200);
    const keys = await redis.client.keys('rl:*');
    expect(keys.some((key) => key.includes('otpRequest:otp-req-phone:phone:'))).toBe(true);
    for (const key of keys) {
      expect(key).not.toContain(phoneA);
      expect(key).not.toContain('715500002');
    }
  });

  it('caps data exports per day per user', async () => {
    const { owner } = await setupPublishedOwner(app);
    await limiter.resetKeys('*');
    const first = await owner.get('/api/v1/me/export');
    expect(first.status).toBe(200);
    const blocked = await owner.get('/api/v1/me/export');
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('RATE_LIMITED');
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('global per-IP limit', () => {
  let app: TestApp;
  let limiter: RateLimiterService;

  beforeAll(async () => {
    app = await createTestApp({
      RATE_LIMIT_TEST_BYPASS: undefined,
      RATE_LIMIT_GLOBAL_PER_MINUTE: '3',
    });
    limiter = app.app.get(RateLimiterService);
  });

  afterAll(async () => {
    await limiter.resetKeys('*');
    await app.close();
  });

  beforeEach(async () => {
    await limiter.resetKeys('*');
  });

  it('rejects the request past the global per-minute budget with 429 and Retry-After', async () => {
    const client = app.client();
    for (let i = 0; i < 3; i += 1) {
      expect((await client.get('/api/v1/lookups')).status).toBe(200);
    }
    const blocked = await client.get('/api/v1/lookups');
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked.body)).toBe('RATE_LIMITED');
    const retryAfter = Number(blocked.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);

    const count = await limiter.peek(await firstGlobalKey(app));
    expect(count).toBe(4);
  });
});

async function firstGlobalKey(app: TestApp): Promise<string> {
  const redis = app.app.get(RedisService);
  const keys = await redis.client.keys('rl:global:ip:*');
  const key = keys[0] ?? '';
  return key.replace(/^rl:/, '');
}
