import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthUser } from './context';
import { AppError } from './errors';
import type { AppRequest } from './http';
import type { RateLimitPolicyName } from './rate-limit.policies';

/* ----------------------------- Auth metadata ----------------------------- */

export const IS_PUBLIC_KEY = 'george:isPublic';
export const ADMIN_ONLY_KEY = 'george:adminOnly';
export const STAFF_ONLY_KEY = 'george:staffOnly';
export const RATE_LIMIT_POLICY_KEY = 'george:rateLimitPolicy';
export const SKIP_RATE_LIMIT_KEY = 'george:skipRateLimit';

/**
 * Route is reachable without a session. A valid session is still resolved
 * when a cookie is present so public views can include approved fields.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/** Route requires an authenticated user with the ADMIN role. */
export const AdminOnly = (): MethodDecorator & ClassDecorator => SetMetadata(ADMIN_ONLY_KEY, true);

/** Route requires an authenticated trust & safety reviewer (STAFF or ADMIN). */
export const StaffOnly = (): MethodDecorator & ClassDecorator => SetMetadata(STAFF_ONLY_KEY, true);

/** Attaches a per-route rate limit policy (see RATE_LIMIT_POLICIES). */
export const RateLimitPolicy = (policy: RateLimitPolicyName): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_POLICY_KEY, policy);

export { ZBody, ZParam, ZQuery } from './validation';

/** Disables the global per-IP rate limit for a route (health checks only). */
export const SkipRateLimit = (): MethodDecorator & ClassDecorator => SetMetadata(SKIP_RATE_LIMIT_KEY, true);

/* --------------------------- Parameter decorators ------------------------ */

/** Injects the authenticated user; throws AUTH_REQUIRED if absent. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AppRequest>();
  if (!req.user) throw AppError.unauthorized();
  return req.user;
});

/** Injects the authenticated user or null for public/optional routes. */
export const CurrentUserOptional = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | null => {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    return req.user ?? null;
  },
);

/** Server-computed keyed hash of the client IP (never the raw address). */
export const ClientIpHash = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<AppRequest>();
  return req.ipHash ?? 'unknown';
});

