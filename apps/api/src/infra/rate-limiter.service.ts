import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../config/env';
import { APP_CONFIG } from '../config/config.tokens';
import { RedisService } from './redis.service';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  retryAfterSeconds: number;
}

const FIXED_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

/**
 * Fixed-window counters in Redis. Used for global and per-route rate limits
 * and for daily anti-scraping caps. Keys are derived from hashed subjects so
 * no phone numbers or IP addresses are stored in Redis.
 */
@Injectable()
export class RateLimiterService {
  constructor(
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    if (this.config.nodeEnv === 'test' && process.env.RATE_LIMIT_TEST_BYPASS === 'true') {
      // Integration tests that exercise unrelated behaviour can opt out of
      // poisoning shared counters; dedicated rate-limit tests never set this.
      return { allowed: true, count: 1, limit, retryAfterSeconds: 0 };
    }
    const result = (await this.redis.client.eval(
      FIXED_WINDOW_LUA,
      1,
      `rl:${key}`,
      String(windowSeconds),
    )) as [number, number];
    const count = Number(result[0]);
    const ttl = Number(result[1]);
    return {
      allowed: count <= limit,
      count,
      limit,
      retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  }

  /** Reads a counter without incrementing (diagnostics and tests). */
  async peek(key: string): Promise<number> {
    const value = await this.redis.client.get(`rl:${key}`);
    return value ? Number(value) : 0;
  }

  async resetKeys(pattern: string): Promise<void> {
    const keys = await this.redis.client.keys(`rl:${pattern}`);
    if (keys.length > 0) await this.redis.client.del(...keys);
  }
}
