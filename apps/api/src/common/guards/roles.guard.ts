import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ADMIN_ONLY_KEY, STAFF_ONLY_KEY } from '../decorators';
import { AppError } from '../errors';
import type { AppRequest } from '../http';

/**
 * Role gate for staff/admin routes, deny by default:
 *  - @AdminOnly() requires ADMIN.
 *  - @StaffOnly() requires STAFF or ADMIN.
 * Users with role USER always receive 403 FORBIDDEN.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const adminOnly = this.reflector.getAllAndOverride<boolean>(ADMIN_ONLY_KEY, targets) ?? false;
    const staffOnly = this.reflector.getAllAndOverride<boolean>(STAFF_ONLY_KEY, targets) ?? false;
    if (!adminOnly && !staffOnly) return true;

    const req = context.switchToHttp().getRequest<AppRequest>();
    if (!req.user) throw AppError.unauthorized('AUTH_REQUIRED');
    if (adminOnly && req.user.role !== 'ADMIN') throw AppError.forbidden('FORBIDDEN');
    if (staffOnly && req.user.role !== 'ADMIN' && req.user.role !== 'STAFF') {
      throw AppError.forbidden('FORBIDDEN');
    }
    return true;
  }
}
