import { timingSafeEqual } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../config/config.tokens';
import { AppError } from '../errors';
import { CSRF_HEADER, type AppRequest, cookieNames, parseCookies } from '../http';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for every state-changing request: the Origin must be one of
 * the configured web origins and the `x-csrf-token` header must equal the
 * `csrf` cookie (double-submit).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AppRequest>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) return true;

    const origin = req.headers.origin;
    if (typeof origin !== 'string' || !this.config.webOrigins.includes(origin)) {
      throw AppError.forbidden('CSRF_FAILED');
    }

    const names = cookieNames(this.config);
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[names.csrf];
    const headerValue = req.headers[CSRF_HEADER];
    const headerToken = Array.isArray(headerValue) ? headerValue[0] : headerValue;

    if (!cookieToken || !headerToken || !constantTimeEquals(cookieToken, headerToken)) {
      throw AppError.forbidden('CSRF_FAILED');
    }
    return true;
  }
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}
