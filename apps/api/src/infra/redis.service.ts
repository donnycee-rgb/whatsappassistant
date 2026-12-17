import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { RedisOptions as BullRedisOptions } from 'bullmq';
import type { AppConfig } from '../config/env';
import { APP_CONFIG } from '../config/config.tokens';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;
  private readonly redisUrl: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.redisUrl = config.redisUrl;
    this.client = new Redis(this.redisUrl, {
      lazyConnect: false,
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
    });
    this.client.on('error', () => {
      // Errors surface through command failures and health checks; this
      // listener prevents an unhandled 'error' event from crashing the process.
    });
  }

  /** Connection options suitable for BullMQ (requires unlimited retries). */
  bullConnection(): BullRedisOptions {
    const url = new URL(this.redisUrl);
    return {
      host: url.hostname,
      port: Number(url.port || 6379),
      username: url.username ? decodeURIComponent(url.username) : undefined,
      password: url.password ? decodeURIComponent(url.password) : undefined,
      tls: url.protocol === 'rediss:' ? {} : undefined,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
