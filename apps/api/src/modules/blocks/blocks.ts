import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { blockCreateSchema, idParamSchema, maskPhone, type BlockCreateInput, type BlockedUser } from '@george/shared';
import { Injectable } from '@nestjs/common';
import { AuthUser } from '../../common/context';
import { CurrentUser, ZParam } from '../../common/decorators';
import { AppError } from '../../common/errors';
import { ZBody } from '../../common/validation';
import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';

@Injectable()
export class BlocksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Blocks a viewer from the owner's profile. Any pending or approved access
   * request from that viewer is closed at the same time, so blocking can never
   * leave an approved field visible.
   */
  async block(actor: { id: string; role: string }, input: BlockCreateInput): Promise<{ blocked: true }> {
    const ownerProfile = await this.prisma.profile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!ownerProfile) throw AppError.notFound('PROFILE_NOT_FOUND');

    let targetUserId: string | null = null;
    if (input.userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: input.userId },
        select: { id: true, deletedAt: true },
      });
      if (user && user.deletedAt === null) targetUserId = user.id;
    } else if (input.handle) {
      const profile = await this.prisma.profile.findUnique({
        where: { handle: input.handle },
        select: { userId: true },
      });
      targetUserId = profile?.userId ?? null;
    }
    if (!targetUserId) throw AppError.notFound('USER_NOT_FOUND');
    if (targetUserId === actor.id) throw AppError.badRequest('CANNOT_BLOCK_SELF');

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.block.upsert({
        where: {
          blockerProfileId_blockedUserId: { blockerProfileId: ownerProfile.id, blockedUserId: targetUserId },
        },
        create: { blockerProfileId: ownerProfile.id, blockedUserId: targetUserId },
        update: {},
      }),
      this.prisma.accessRequest.updateMany({
        where: { profileId: ownerProfile.id, requesterId: targetUserId, status: 'PENDING' },
        data: { status: 'DENIED', decidedAt: now, decidedById: actor.id },
      }),
      this.prisma.accessRequest.updateMany({
        where: { profileId: ownerProfile.id, requesterId: targetUserId, status: 'APPROVED' },
        data: { status: 'REVOKED', revokedAt: now },
      }),
    ]);
    await this.audit.log({
      action: 'BLOCK_ADDED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'profile',
      subjectId: ownerProfile.id,
      metadata: { blockedUserId: targetUserId },
    });
    return { blocked: true };
  }

  async unblock(actor: { id: string; role: string }, targetUserId: string): Promise<{ blocked: false }> {
    const ownerProfile = await this.prisma.profile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!ownerProfile) throw AppError.notFound('PROFILE_NOT_FOUND');
    const deleted = await this.prisma.block.deleteMany({
      where: { blockerProfileId: ownerProfile.id, blockedUserId: targetUserId },
    });
    if (deleted.count > 0) {
      await this.audit.log({
        action: 'BLOCK_REMOVED',
        actorId: actor.id,
        actorRole: actor.role,
        subjectType: 'profile',
        subjectId: ownerProfile.id,
        metadata: { blockedUserId: targetUserId },
      });
    }
    return { blocked: false };
  }

  async list(actor: { id: string }): Promise<BlockedUser[]> {
    const ownerProfile = await this.prisma.profile.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!ownerProfile) return [];
    const blocks = await this.prisma.block.findMany({
      where: { blockerProfileId: ownerProfile.id },
      orderBy: { createdAt: 'desc' },
      include: {
        blockedUser: {
          select: { id: true, phone: true, profile: { select: { handle: true, displayName: true } } },
        },
      },
    });
    return blocks.map((block) => ({
      userId: block.blockedUser.id,
      label: block.blockedUser.profile?.displayName ?? maskPhone(block.blockedUser.phone),
      handle: block.blockedUser.profile?.handle ?? null,
      blockedAt: block.createdAt.toISOString(),
    }));
  }
}

@ApiTags('blocks')
@Controller('me/blocks')
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  @Get()
  @ApiOperation({ summary: 'List users you have blocked from your profile', description: 'Guard: session required.' })
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.blocks.list(user) };
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary: 'Block a viewer from your profile',
    description:
      'Guard: session required + CSRF. Body: { userId } or { handle }. Blocking closes any pending/approved access request from that user; they can no longer view, search or request access to your profile.',
  })
  block(@CurrentUser() user: AuthUser, @ZBody(blockCreateSchema) body: BlockCreateInput) {
    return this.blocks.block({ id: user.id, role: user.role }, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Unblock a viewer', description: 'Guard: session required + CSRF. :id is the blocked user id.' })
  unblock(@CurrentUser() user: AuthUser, @ZParam(idParamSchema) params: { id: string }) {
    return this.blocks.unblock({ id: user.id, role: user.role }, params.id);
  }
}
