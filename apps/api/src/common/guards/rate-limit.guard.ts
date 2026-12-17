import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { normalizeKenyanPhone } from '@george/shared';
import type { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../config/config.tokens';
import { RATE_LIMIT_POLICY_KEY, SKIP_RATE_LIMIT_KEY } from '../decorators';
import { AppError } from '../errors';
import type { AppRequest } from '../http';
import { RateLimiterService } from '../../infra/rate-limiter.service';
import { CryptoService } from '../../infra/crypto.service';
import { RATE_LIMIT_POLICIES, type RateLimitSubject } from '../rate-limit.policies';

/**
 * Applies the global per-IP limit plus any per-route policy buckets (minute
 * limits and daily anti-scraping caps). Subjects are hashed before they touch
 * Redis keys.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiterService,
    private readonly crypto: CryptoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const skipAll = this.reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT_KEY, targets) ?? false;
    if (skipAll) return true;

    const req = context.switchToHttp().getRequest<AppRequest>();
    const ipHash = req.ipHash ?? 'unknown';

    const globalResult = await this.limiter.consume(
      `global:ip:${ipHash}`,
      this.config.rateLimits.globalPerMinute,
      60,
    );
    if (!globalResult.allowed) {
      throw AppError.tooMany(globalResult.retryAfterSeconds, 'RATE_LIMITED');
    }

    const policyName = this.reflector.getAllAndOverride<string>(RATE_LIMIT_POLICY_KEY, targets);
    if (!policyName) return true;
    const policyFactory = RATE_LIMIT_POLICIES[policyName as keyof typeof RATE_LIMIT_POLICIES];
    if (!policyFactory) return true;

    for (const bucket of policyFactory(this.config)) {
      const subject = this.resolveSubject(bucket.subject, req, ipHash);
      if (!subject) continue;
      const result = await this.limiter.consume(
        `${policyName}:${bucket.key}:${subject}`,
        bucket.limit,
        bucket.windowSeconds,
      );
      if (!result.allowed) {
        throw AppError.tooMany(result.retryAfterSeconds, bucket.code ?? 'RATE_LIMITED');
      }
    }
    return true;
  }

  private resolveSubject(subject: RateLimitSubject, req: AppRequest, ipHash: string): string | null {
    switch (subject) {
      case 'ip':
        return `ip:${ipHash}`;
      case 'user':
        return req.user ? `user:${req.user.id}` : null;
      case 'phone': {
        const body = req.body as Record<string, unknown> | undefined;
        const raw = body && typeof body === 'object' ? body.phone : undefined;
        if (typeof raw !== 'string') return null;
        const phone = normalizeKenyanPhone(raw);
        if (!phone) return null;
        return `phone:${this.crypto.hashPhoneForCounter(phone)}`;
      }
      case 'ip+phone': {
        const phone = this.resolveSubject('phone', req, ipHash);
        return phone ? `${phone}:${ipHash}` : null;
      }
      default:
        return null;
    }
  }
}
