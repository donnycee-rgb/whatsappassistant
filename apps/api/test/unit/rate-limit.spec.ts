import { loadConfig, type AppConfig } from '../../src/config/env';
import { RATE_LIMIT_POLICIES } from '../../src/common/rate-limit.policies';
import { RateLimiterService } from '../../src/infra/rate-limiter.service';
import type { RedisService } from '../../src/infra/redis.service';

/**
 * In-memory model of the Redis fixed-window Lua script: INCR the counter, set
 * the TTL on first increment, return [count, ttl]. Time can be advanced.
 */
class FakeRedis {
  private now = 1_000;
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();

  async eval(
    _script: string,
    _numKeys: number,
    key: string,
    windowSeconds: string,
  ): Promise<[number, number]> {
    const seconds = Number(windowSeconds);
    const normalized = key.replace(/^rl:/, '');
    let entry = this.entries.get(normalized);
    if (!entry || entry.expiresAt <= this.now) {
      entry = { count: 0, expiresAt: this.now + seconds };
      this.entries.set(normalized, entry);
    }
    entry.count += 1;
    return [entry.count, Math.max(0, entry.expiresAt - this.now)];
  }

  async get(rawKey: string): Promise<string | null> {
    const key = rawKey.replace(/^rl:/, '');
    const entry = this.entries.get(key);
    if (!entry || entry.expiresAt <= this.now) return null;
    return String(entry.count);
  }

  async keys(pattern: string): Promise<string[]> {
    const prefix = pattern.replace(/^rl:/, '').replace(/\*$/, '');
    return Array.from(this.entries.keys())
      .filter((key) => key.startsWith(prefix))
      .map((key) => `rl:${key}`);
  }

  async del(...keys: string[]): Promise<number> {
    let deleted = 0;
    for (const rawKey of keys) {
      if (this.entries.delete(rawKey.replace(/^rl:/, ''))) deleted += 1;
    }
    return deleted;
  }

  advance(seconds: number): void {
    this.now += seconds * 1000;
  }
}

function createLimiter(config: AppConfig): { limiter: RateLimiterService; redis: FakeRedis } {
  const redis = new FakeRedis();
  const limiter = new RateLimiterService({ client: redis } as unknown as RedisService, config);
  return { limiter, redis };
}

describe('RateLimiterService fixed windows', () => {
  const originalBypass = process.env.RATE_LIMIT_TEST_BYPASS;

  afterEach(() => {
    if (originalBypass === undefined) delete process.env.RATE_LIMIT_TEST_BYPASS;
    else process.env.RATE_LIMIT_TEST_BYPASS = originalBypass;
  });

  it('allows requests up to the limit, then blocks with a retry-after inside the window', async () => {
    delete process.env.RATE_LIMIT_TEST_BYPASS;
    const config = loadConfig();
    const { limiter } = createLimiter(config);

    const first = await limiter.consume('search:ip:abc', 3, 60);
    expect(first).toMatchObject({ allowed: true, count: 1, limit: 3 });
    const second = await limiter.consume('search:ip:abc', 3, 60);
    expect(second).toMatchObject({ allowed: true, count: 2, limit: 3 });
    const third = await limiter.consume('search:ip:abc', 3, 60);
    expect(third).toMatchObject({ allowed: true, count: 3, limit: 3 });

    const blocked = await limiter.consume('search:ip:abc', 3, 60);
    expect(blocked.allowed).toBe(false);
    expect(blocked.count).toBe(4);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(await limiter.peek('search:ip:abc')).toBe(4);
  });

  it('keeps counters independent per key', async () => {
    delete process.env.RATE_LIMIT_TEST_BYPASS;
    const config = loadConfig();
    const { limiter } = createLimiter(config);

    await limiter.consume('k:a', 1, 60);
    await limiter.consume('k:a', 1, 60);
    const other = await limiter.consume('k:b', 1, 60);
    expect(other.allowed).toBe(true);
    expect((await limiter.consume('k:a', 1, 60)).allowed).toBe(false);
  });

  it('resets the counter after the window expires', async () => {
    delete process.env.RATE_LIMIT_TEST_BYPASS;
    const config = loadConfig();
    const { limiter, redis } = createLimiter(config);

    await limiter.consume('window', 1, 60);
    expect((await limiter.consume('window', 1, 60)).allowed).toBe(false);

    redis.advance(61);
    const afterWindow = await limiter.consume('window', 1, 60);
    expect(afterWindow).toMatchObject({ allowed: true, count: 1 });
  });

  it('resets only keys matching the given prefix', async () => {
    delete process.env.RATE_LIMIT_TEST_BYPASS;
    const config = loadConfig();
    const { limiter } = createLimiter(config);

    await limiter.consume('search:user:a', 1, 60);
    await limiter.consume('search:ip:a', 1, 60);
    await limiter.consume('otp-req-ip:a', 1, 60);

    await limiter.resetKeys('search:*');
    expect(await limiter.peek('search:user:a')).toBe(0);
    expect(await limiter.peek('search:ip:a')).toBe(0);
    expect(await limiter.peek('otp-req-ip:a')).toBe(1);
  });

  it('skips Redis entirely when the explicit test bypass is set in the test environment', async () => {
    process.env.RATE_LIMIT_TEST_BYPASS = 'true';
    const config = loadConfig();
    const { limiter } = createLimiter(config);

    for (let index = 0; index < 5; index += 1) {
      const result = await limiter.consume('bypass', 1, 60);
      expect(result.allowed).toBe(true);
    }
    expect(await limiter.peek('bypass')).toBe(0);
  });
});

describe('rate limit policies resolve every limit from configuration', () => {
  const config = loadConfig();

  it('derives OTP request limits per phone and per IP', () => {
    const buckets = RATE_LIMIT_POLICIES.otpRequest(config);
    expect(buckets).toEqual([
      expect.objectContaining({
        subject: 'phone',
        limit: config.rateLimits.otpRequestPerPhonePerHour,
        windowSeconds: 3600,
      }),
      expect.objectContaining({
        subject: 'ip',
        limit: config.rateLimits.otpRequestPerIpPerHour,
        windowSeconds: 3600,
      }),
    ]);
  });

  it('derives search minute limits and daily anti-scraping caps with DAILY_LIMIT_REACHED', () => {
    const buckets = RATE_LIMIT_POLICIES.search(config);
    const minuteUser = buckets.find((bucket) => bucket.key === 'search-user-min');
    const minuteIp = buckets.find((bucket) => bucket.key === 'search-ip-min');
    const dayUser = buckets.find((bucket) => bucket.key === 'search-user-day');
    const dayIp = buckets.find((bucket) => bucket.key === 'search-ip-day');

    expect(minuteUser).toMatchObject({
      subject: 'user',
      limit: config.rateLimits.searchPerMinute,
      windowSeconds: 60,
    });
    expect(minuteIp).toMatchObject({
      subject: 'ip',
      limit: config.rateLimits.searchPerMinute,
      windowSeconds: 60,
    });
    expect(dayUser).toMatchObject({
      subject: 'user',
      limit: config.scraping.dailySearchCapPerUser,
      windowSeconds: 86400,
      code: 'DAILY_LIMIT_REACHED',
    });
    expect(dayIp).toMatchObject({
      subject: 'ip',
      limit: config.scraping.dailySearchCapPerIp,
      windowSeconds: 86400,
      code: 'DAILY_LIMIT_REACHED',
    });
    expect(dayUser?.code).not.toBe(minuteUser?.code);
  });

  it('derives profile view, access request, upload, export and status limits', () => {
    const profileView = RATE_LIMIT_POLICIES.profileView(config);
    expect(profileView.find((bucket) => bucket.key === 'profile-view-user-min')?.limit).toBe(
      config.rateLimits.profileViewPerMinute,
    );
    expect(profileView.find((bucket) => bucket.key === 'profile-view-user-day')?.limit).toBe(
      config.scraping.dailyProfileViewCapPerUser,
    );
    expect(RATE_LIMIT_POLICIES.accessRequestCreate(config)[0]?.limit).toBe(
      config.rateLimits.accessRequestsPerDay,
    );
    expect(RATE_LIMIT_POLICIES.photoUpload(config)[0]?.limit).toBe(
      config.rateLimits.uploadsPerHour,
    );
    expect(RATE_LIMIT_POLICIES.dataExport(config)[0]?.limit).toBe(
      config.rateLimits.exportsPerDay,
    );
    expect(RATE_LIMIT_POLICIES.statusChange(config)[0]?.limit).toBe(
      config.rateLimits.statusChangesPerHour,
    );
    expect(RATE_LIMIT_POLICIES.reportCreate(config)[0]?.limit).toBe(
      config.rateLimits.reportsPerDay,
    );
  });

  it('changes when configuration changes (no hardcoded limits)', () => {
    const custom: AppConfig = {
      ...config,
      rateLimits: { ...config.rateLimits, searchPerMinute: 7 },
      scraping: { ...config.scraping, dailySearchCapPerUser: 11 },
    };
    const buckets = RATE_LIMIT_POLICIES.search(custom);
    expect(buckets.find((bucket) => bucket.key === 'search-user-min')?.limit).toBe(7);
    expect(buckets.find((bucket) => bucket.key === 'search-user-day')?.limit).toBe(11);
    expect(RATE_LIMIT_POLICIES.otpRequest(custom)).toEqual(RATE_LIMIT_POLICIES.otpRequest(config));
  });
});
