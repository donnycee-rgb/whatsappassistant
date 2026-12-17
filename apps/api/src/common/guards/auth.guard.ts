import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@george/shared';
import type { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../config/config.tokens';
import { IS_PUBLIC_KEY } from '../decorators';
import { AppError } from '../errors';
import { type AppRequest, type AppResponse, clearCookie, cookieNames, parseCookies } from '../http';
import type { AuthUser } from '../context';
import { PrismaService } from '../../infra/prisma.service';
import { CryptoService } from '../../infra/crypto.service';

/**
 * Session authentication. Deny by default: every route requires a valid
 * session unless explicitly marked @Public(). Sessions are opaque random
 * tokens whose SHA-256 is stored server-side; idle and absolute timeouts are
 * enforced here on every request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<AppRequest>();
    const res = http.getResponse<AppResponse>();
    const isPublic =
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]) ??
      false;

    req.user = null;
    req.sessionToken = null;

    const names = cookieNames(this.config);
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[names.session];

    if (token) {
      const now = new Date();
      const tokenHash = this.crypto.sha256Hex(token);
      const session = await this.prisma.session.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      const idleDeadline = session
        ? new Date(session.lastSeenAt.getTime() + this.config.session.idleTimeoutSeconds * 1000)
        : null;
      const valid =
        session !== null &&
        session.revokedAt === null &&
        session.expiresAt > now &&
        idleDeadline !== null &&
        idleDeadline > now &&
        session.user.deletedAt === null;

      if (valid && session) {
        const user: AuthUser = {
          id: session.user.id,
          role: session.user.role as Role,
          phone: session.user.phone,
          sessionId: session.id,
        };
        req.user = user;
        req.sessionToken = token;
        // Sliding idle timeout: touch at most once per minute to cut writes.
        if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
          await this.prisma.session.update({
            where: { id: session.id },
            data: { lastSeenAt: now },
          });
        }
      } else {
        clearCookie(res, this.config, names.session);
      }
    }

    if (!req.user && !isPublic) {
      throw AppError.unauthorized('AUTH_REQUIRED');
    }
    return true;
  }
}
