import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  maskPhone,
  type AdminReportResolveInput,
  type AuditLogItem,
  type Paginated,
  type ReportItem,
  type ReportStatus,
} from '@george/shared';
import { decodeCursor, decodeIntCursor, encodeCursor, encodeIntCursor } from '../../common/cursor';
import { AppError } from '../../common/errors';
import type { AppConfig } from '../../config/env';
import { APP_CONFIG } from '../../config/config.tokens';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';

interface AdminActor {
  id: string;
  role: string;
}

const reportInclude = {
  reason: { select: { name: true } },
  reporter: { select: { id: true, phone: true, profile: { select: { displayName: true } } } },
  profile: {
    select: { id: true, handle: true, displayName: true, type: true, status: true, verifiedBusinessAt: true },
  },
} satisfies Prisma.ReportInclude;

type ReportRow = Prisma.ReportGetPayload<{ include: typeof reportInclude }>;

const DEFAULT_PAGE = 20;

/**
 * Trust & safety and administration.
 *  - STAFF (and ADMIN) can review the report queue and resolve/dismiss reports,
 *    and read the audit log.
 *  - ADMIN can additionally suspend/restore profiles and verify/unverify
 *    business profiles.
 * Every mutation is written to the append-only audit log.
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /* ------------------------------ Reports ------------------------------- */

  async listReports(params: {
    status?: ReportStatus;
    cursor?: string;
    limit?: number;
  }): Promise<Paginated<ReportItem>> {
    const limit = params.limit ?? DEFAULT_PAGE;
    let cursorId: string | null = null;
    if (params.cursor) {
      const decoded = decodeCursor<{ id?: unknown }>(params.cursor, this.config.otp.hmacSecret);
      if (!decoded || typeof decoded.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(decoded.id)) {
        throw AppError.badRequest('INVALID_CURSOR');
      }
      cursorId = decoded.id;
    }

    const rows = await this.prisma.report.findMany({
      where: params.status ? { status: params.status } : {},
      include: reportInclude,
      orderBy: { id: 'desc' },
      take: limit + 1,
      ...(cursorId !== null ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.toReportItem(row)),
      nextCursor: hasMore && last ? encodeCursor({ id: last.id }, this.config.otp.hmacSecret) : null,
    };
  }

  async resolveReport(actor: AdminActor, reportId: string, input: AdminReportResolveInput): Promise<ReportItem> {
    const existing = await this.prisma.report.findUnique({ where: { id: reportId }, select: { id: true, status: true, profileId: true } });
    if (!existing) throw AppError.notFound('REPORT_NOT_FOUND');
    if (existing.status !== 'OPEN') throw AppError.conflict('REPORT_NOT_OPEN');

    const now = new Date();
    const updated = await this.prisma.report.update({
      where: { id: existing.id },
      data: {
        status: input.outcome,
        reviewedAt: now,
        reviewedById: actor.id,
        resolutionNote: input.note ? input.note : null,
      },
      include: reportInclude,
    });
    await this.audit.log({
      action: input.outcome === 'RESOLVED' ? 'REPORT_RESOLVED' : 'REPORT_DISMISSED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'report',
      subjectId: existing.id,
      metadata: { profileId: existing.profileId },
    });
    return this.toReportItem(updated);
  }

  /* ------------------------------ Profiles ------------------------------ */

  async suspendProfile(actor: AdminActor, profileId: string, reason: string): Promise<{ id: string; status: 'SUSPENDED' }> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true, status: true },
    });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    if (profile.status !== 'PUBLISHED') throw AppError.conflict('PROFILE_NOT_PUBLISHED');

    await this.prisma.profile.update({
      where: { id: profile.id },
      data: { status: 'SUSPENDED', suspendedAt: new Date(), suspendedReason: reason },
    });
    await this.audit.log({
      action: 'ADMIN_PROFILE_SUSPENDED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'profile',
      subjectId: profile.id,
      metadata: { reason },
    });
    return { id: profile.id, status: 'SUSPENDED' };
  }

  async restoreProfile(actor: AdminActor, profileId: string): Promise<{ id: string; status: 'PUBLISHED' }> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true, status: true },
    });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    if (profile.status !== 'SUSPENDED') throw AppError.conflict('PROFILE_NOT_SUSPENDED');

    await this.prisma.profile.update({
      where: { id: profile.id },
      data: { status: 'PUBLISHED', suspendedAt: null, suspendedReason: null },
    });
    await this.audit.log({
      action: 'ADMIN_PROFILE_RESTORED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'profile',
      subjectId: profile.id,
    });
    return { id: profile.id, status: 'PUBLISHED' };
  }

  async verifyBusiness(
    actor: AdminActor,
    profileId: string,
    verified: boolean,
  ): Promise<{ id: string; verifiedBusinessAt: string | null }> {
    const profile = await this.prisma.profile.findUnique({
      where: { id: profileId },
      select: { id: true, type: true, verifiedBusinessAt: true },
    });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    if (profile.type !== 'BUSINESS') throw AppError.badRequest('NOT_A_BUSINESS');

    const now = new Date();
    const verifiedBusinessAt = verified ? (profile.verifiedBusinessAt ?? now) : null;
    await this.prisma.profile.update({ where: { id: profile.id }, data: { verifiedBusinessAt } });
    await this.audit.log({
      action: verified ? 'ADMIN_BUSINESS_VERIFIED' : 'ADMIN_BUSINESS_UNVERIFIED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'profile',
      subjectId: profile.id,
    });
    return { id: profile.id, verifiedBusinessAt: verifiedBusinessAt ? verifiedBusinessAt.toISOString() : null };
  }

  /* ------------------------------ Audit log ----------------------------- */

  async listAudit(params: { action?: string; cursor?: string; limit?: number }): Promise<Paginated<AuditLogItem>> {
    const limit = params.limit ?? DEFAULT_PAGE;
    let cursorId: bigint | undefined;
    if (params.cursor) {
      const decoded = decodeIntCursor(params.cursor);
      if (decoded === null) throw AppError.badRequest('INVALID_CURSOR');
      cursorId = decoded;
    }
    let action: string | undefined;
    if (params.action) {
      if (!(AUDIT_ACTIONS as readonly string[]).includes(params.action)) {
        throw AppError.badRequest('VALIDATION_ERROR', { action: 'validation.lookup' });
      }
      action = params.action;
    }

    const result = await this.audit.list({ action, cursor: cursorId, limit });
    return {
      items: result.items.map((row) => ({
        id: row.id.toString(),
        actorId: row.actorId,
        actorRole: row.actorRole,
        action: row.action,
        subjectType: row.subjectType,
        subjectId: row.subjectId,
        metadata: (row.metadata as Record<string, unknown> | null) ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      nextCursor: result.nextCursor !== null ? encodeIntCursor(result.nextCursor) : null,
    };
  }

  private toReportItem(row: ReportRow): ReportItem {
    return {
      id: row.id,
      status: row.status,
      reason: row.reason.name,
      details: row.details,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      resolutionNote: row.resolutionNote,
      reporter: {
        userId: row.reporter?.id ?? null,
        label: row.reporter ? (row.reporter.profile?.displayName ?? maskPhone(row.reporter.phone)) : '',
      },
      profile: {
        id: row.profile.id,
        handle: row.profile.handle,
        displayName: row.profile.displayName,
        type: row.profile.type,
        status: row.profile.status,
        verifiedBusiness: row.profile.verifiedBusinessAt !== null,
      },
    };
  }
}
