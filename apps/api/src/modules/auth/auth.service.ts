import { Inject, Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { AuthSessionResponse, MeResponse, Role, SessionItem, SessionUser } from '@george/shared';
import { maskPhone } from '@george/shared';
import { APP_CONFIG } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { AppError } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { CryptoService } from '../../infra/crypto.service';
import { PrismaService } from '../../infra/prisma.service';
import { SMS_PROVIDER, type SmsProvider } from '../../infra/sms/sms.provider';

export interface ClientMeta {
  ipHash: string;
  userAgent: string | null;
}

export interface IssuedSession {
  sessionId: string;
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
  ) {}

  /* ------------------------------ OTP flow ------------------------------- */

  /**
   * Creates a single-use OTP challenge and sends it by SMS. The caller's
   * response is identical whether or not the phone number has an account.
   */
  async requestOtp(phone: string, meta: ClientMeta): Promise<void> {
    const now = new Date();
    // Only the most recent challenge for a phone may be used.
    await this.prisma.otpChallenge.updateMany({
      where: { phone, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });

    const code = this.crypto.generateOtpCode();
    const challenge = await this.prisma.otpChallenge.create({
      data: {
        phone,
        codeHash: this.crypto.hashOtpCode(phone, code),
        expiresAt: new Date(now.getTime() + this.config.otp.ttlSeconds * 1000),
        ipHash: meta.ipHash,
      },
    });
    try {
      await this.sms.sendOtp(phone, code);
    } catch (error) {
      await this.prisma.otpChallenge
        .update({ where: { id: challenge.id }, data: { consumedAt: new Date() } })
        .catch(() => undefined);
      throw error;
    }
  }

  /**
   * Verifies a submitted OTP: 6-digit comparison against the HMAC, max
   * attempts, single use, expiry. On success creates (or restores) the user,
   * records consent at sign-up, writes the audit log and starts a session.
   */
  async verifyOtp(
    phone: string,
    code: string,
    meta: ClientMeta,
  ): Promise<AuthSessionResponse & { session: IssuedSession }> {
    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { phone, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) throw AppError.badRequest('OTP_INVALID');
    if (challenge.expiresAt <= now) throw AppError.badRequest('OTP_EXPIRED');
    if (challenge.attempts >= this.config.otp.maxAttempts) {
      throw AppError.badRequest('OTP_ATTEMPTS_EXCEEDED');
    }

    const candidateHash = this.crypto.hashOtpCode(phone, code);
    if (!this.crypto.safeEqualHex(candidateHash, challenge.codeHash)) {
      const updated = await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      if (updated.attempts >= this.config.otp.maxAttempts) {
        throw AppError.badRequest('OTP_ATTEMPTS_EXCEEDED');
      }
      throw AppError.badRequest('OTP_INVALID');
    }

    const consumed = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw AppError.badRequest('OTP_INVALID');

    let user = await this.prisma.user.findUnique({ where: { phone } });
    let created = false;
    let restoredFromDeletion = false;

    if (!user) {
      user = await this.prisma.$transaction(async (tx) => {
        const createdUser = await tx.user.create({
          data: { phone, phoneVerifiedAt: now },
        });
        await tx.consentRecord.create({
          data: {
            userId: createdUser.id,
            policyVersion: this.config.policyVersion,
            consentedAt: now,
            ipHash: meta.ipHash,
          },
        });
        return createdUser;
      });
      created = true;
    } else if (user.deletedAt !== null) {
      // Grace period: signing in again cancels the pending deletion.
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { deletedAt: null, deletionScheduledAt: null, phoneVerifiedAt: user.phoneVerifiedAt ?? now },
      });
      restoredFromDeletion = true;
    } else if (!user.phoneVerifiedAt) {
      user = await this.prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: now } });
    }

    const session = await this.createSession(user.id, meta);
    const profile = await this.prisma.profile.findUnique({ where: { userId: user.id }, select: { id: true } });

    await this.audit.log({
      action: created ? 'AUTH_SIGNUP' : 'AUTH_LOGIN',
      actorId: user.id,
      actorRole: user.role,
      subjectType: 'user',
      subjectId: user.id,
      metadata: restoredFromDeletion ? { restoredFromDeletion: true } : undefined,
    });
    if (restoredFromDeletion) {
      await this.audit.log({
        action: 'ACCOUNT_DELETION_CANCELLED',
        actorId: user.id,
        actorRole: user.role,
        subjectType: 'user',
        subjectId: user.id,
      });
    }

    return {
      user: toSessionUser(user),
      hasProfile: profile !== null,
      csrfToken: session.csrfToken,
      restoredFromDeletion,
      session,
    };
  }

  async createSession(userId: string, meta: ClientMeta): Promise<IssuedSession> {
    const now = new Date();
    const sessionToken = this.crypto.generateSessionToken();
    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash: this.crypto.sha256Hex(sessionToken),
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + this.config.session.absoluteTimeoutSeconds * 1000),
        ipHash: meta.ipHash,
        userAgent: meta.userAgent ? meta.userAgent.slice(0, 200) : null,
      },
    });
    return {
      sessionId: session.id,
      sessionToken,
      csrfToken: this.crypto.generateCsrfToken(),
      expiresAt: session.expiresAt,
    };
  }

  /* ------------------------------ Sessions ------------------------------- */

  async logout(actor: { id: string; role: Role; sessionId: string }): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: actor.sessionId, userId: actor.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      action: 'AUTH_LOGOUT',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'session',
      subjectId: actor.sessionId,
    });
  }

  async revokeAllSessions(actor: { id: string; role: Role }): Promise<number> {
    const result = await this.prisma.session.updateMany({
      where: { userId: actor.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      action: 'AUTH_SESSIONS_REVOKED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'user',
      subjectId: actor.id,
      metadata: { revoked: result.count },
    });
    return result.count;
  }

  async listSessions(userId: string, currentSessionId: string): Promise<SessionItem[]> {
    const now = new Date();
    const idleCutoff = new Date(now.getTime() - this.config.session.idleTimeoutSeconds * 1000);
    const sessions = await this.prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
        lastSeenAt: { gt: idleCutoff },
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 50,
    });
    return sessions.map((session) => ({
      id: session.id,
      createdAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
      current: session.id === currentSessionId,
    }));
  }

  async revokeSession(
    actor: { id: string; role: Role; sessionId: string },
    targetSessionId: string,
  ): Promise<{ revokedCurrent: boolean }> {
    const session = await this.prisma.session.findFirst({
      where: { id: targetSessionId, userId: actor.id },
    });
    if (!session) throw AppError.notFound('SESSION_NOT_FOUND');
    if (session.revokedAt === null) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await this.audit.log({
        action: 'AUTH_LOGOUT',
        actorId: actor.id,
        actorRole: actor.role,
        subjectType: 'session',
        subjectId: session.id,
        metadata: { forced: true },
      });
    }
    return { revokedCurrent: session.id === actor.sessionId };
  }

  async getMe(actor: { id: string }): Promise<MeResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      include: { profile: { select: { handle: true, type: true, status: true, displayName: true } } },
    });
    if (!user || user.deletedAt !== null) throw AppError.unauthorized('AUTH_REQUIRED');
    return {
      user: toSessionUser(user),
      profile: user.profile
        ? {
            handle: user.profile.handle,
            type: user.profile.type,
            status: user.profile.status,
            displayName: user.profile.displayName,
          }
        : null,
      deletionScheduledAt: user.deletionScheduledAt ? user.deletionScheduledAt.toISOString() : null,
    };
  }
}

export function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    phone: user.phone,
    role: user.role as Role,
    phoneVerified: user.phoneVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

export { maskPhone };
