import { Injectable } from '@nestjs/common';
import type { AccessRequestStatus, Prisma } from '@prisma/client';
import { maskPhone, type AccessOverview, type AccessRequestCreateInput } from '@george/shared';
import { AppError } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { profileVisibilityInclude, approvedContentCount, VisibilityService } from '../visibility/visibility.service';

type DecisionAction = 'approve' | 'deny' | 'revoke';

@Injectable()
export class AccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly visibility: VisibilityService,
  ) {}

  /** A signed-in user asks the owner for access to approved-only fields. */
  async createRequest(
    handle: string,
    requester: { id: string; role: string },
    input: AccessRequestCreateInput,
  ): Promise<{ id: string; status: AccessRequestStatus }> {
    const profile = await this.prisma.profile.findUnique({
      where: { handle },
      include: profileVisibilityInclude,
    });
    if (!profile || profile.status !== 'PUBLISHED') throw AppError.notFound('PROFILE_NOT_FOUND');
    if (profile.userId === requester.id) throw AppError.badRequest('CANNOT_REQUEST_OWN');

    const blocked = await this.prisma.block.findUnique({
      where: { blockerProfileId_blockedUserId: { blockerProfileId: profile.id, blockedUserId: requester.id } },
      select: { id: true },
    });
    // Blocked viewers are treated as if the profile does not exist.
    if (blocked) throw AppError.notFound('PROFILE_NOT_FOUND');

    const existing = await this.prisma.accessRequest.findFirst({
      where: { profileId: profile.id, requesterId: requester.id, status: { in: ['PENDING', 'APPROVED'] } },
      select: { id: true, status: true },
    });
    if (existing) throw AppError.conflict('ACCESS_EXISTS');

    const decrypted = this.visibility.decryptContacts(profile.contacts);
    const approvedFields = approvedContentCount({ ...profile, contacts: decrypted });
    if (approvedFields === 0) throw AppError.badRequest('ACCESS_NOT_AVAILABLE');

    const created = await this.prisma.accessRequest.create({
      data: {
        profileId: profile.id,
        requesterId: requester.id,
        message: input.message ? input.message : null,
      },
      select: { id: true, status: true },
    });
    await this.audit.log({
      action: 'ACCESS_REQUESTED',
      actorId: requester.id,
      actorRole: requester.role,
      subjectType: 'profile',
      subjectId: profile.id,
      metadata: { requestId: created.id },
    });
    return { id: created.id, status: created.status };
  }

  async overview(userId: string): Promise<AccessOverview> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: { id: true },
    });

    const [incomingRows, outgoingRows] = await Promise.all([
      profile
        ? this.prisma.accessRequest.findMany({
            where: { profileId: profile.id },
            orderBy: { createdAt: 'desc' },
            take: 200,
            include: {
              requester: {
                select: {
                  id: true,
                  phone: true,
                  profile: { select: { handle: true, displayName: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      this.prisma.accessRequest.findMany({
        where: { requesterId: userId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: {
          profile: { select: { handle: true, displayName: true, type: true } },
        },
      }),
    ]);

    return {
      incoming: incomingRows.map((row) => ({
        id: row.id,
        status: row.status,
        message: row.message,
        createdAt: row.createdAt.toISOString(),
        decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        requester: {
          userId: row.requester.id,
          label: row.requester.profile?.displayName ?? maskPhone(row.requester.phone),
          handle: row.requester.profile?.handle ?? null,
        },
      })),
      outgoing: outgoingRows.map((row) => ({
        id: row.id,
        status: row.status,
        message: row.message,
        createdAt: row.createdAt.toISOString(),
        decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
        revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
        profile: {
          handle: row.profile.handle,
          displayName: row.profile.displayName,
          type: row.profile.type,
        },
      })),
    };
  }

  /**
   * Owner decision. Ownership is checked against the profile that owns the
   * request; a request that belongs to someone else's profile returns 404 so
   * request IDs cannot be probed (IDOR protection).
   */
  async decide(
    owner: { id: string; role: string },
    requestId: string,
    action: DecisionAction,
  ): Promise<{ id: string; status: AccessRequestStatus }> {
    const request = await this.prisma.accessRequest.findUnique({
      where: { id: requestId },
      include: { profile: { select: { id: true, userId: true } } },
    });
    if (!request || request.profile.userId !== owner.id) {
      throw AppError.notFound('ACCESS_NOT_FOUND');
    }

    const now = new Date();
    if (action === 'approve') {
      if (request.status !== 'PENDING') throw AppError.conflict('ACCESS_INVALID_STATE');
      const updated = await this.prisma.accessRequest.update({
        where: { id: request.id },
        data: { status: 'APPROVED', decidedAt: now, decidedById: owner.id },
        select: { id: true, status: true },
      });
      await this.audit.log({
        action: 'ACCESS_APPROVED',
        actorId: owner.id,
        actorRole: owner.role,
        subjectType: 'profile',
        subjectId: request.profile.id,
        metadata: { requestId: request.id, requesterId: request.requesterId },
      });
      return updated;
    }
    if (action === 'deny') {
      if (request.status !== 'PENDING') throw AppError.conflict('ACCESS_INVALID_STATE');
      const updated = await this.prisma.accessRequest.update({
        where: { id: request.id },
        data: { status: 'DENIED', decidedAt: now, decidedById: owner.id },
        select: { id: true, status: true },
      });
      await this.audit.log({
        action: 'ACCESS_DENIED',
        actorId: owner.id,
        actorRole: owner.role,
        subjectType: 'profile',
        subjectId: request.profile.id,
        metadata: { requestId: request.id, requesterId: request.requesterId },
      });
      return updated;
    }
    // revoke: only an approved grant can be revoked
    if (request.status !== 'APPROVED') throw AppError.conflict('ACCESS_INVALID_STATE');
    const updated = await this.prisma.accessRequest.update({
      where: { id: request.id },
      data: { status: 'REVOKED', revokedAt: now },
      select: { id: true, status: true },
    });
    await this.audit.log({
      action: 'ACCESS_REVOKED',
      actorId: owner.id,
      actorRole: owner.role,
      subjectType: 'profile',
      subjectId: request.profile.id,
      metadata: { requestId: request.id, requesterId: request.requesterId },
    });
    return updated;
  }
}

export type { Prisma };
