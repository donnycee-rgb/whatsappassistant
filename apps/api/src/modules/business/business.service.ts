import { Injectable } from '@nestjs/common';
import { Prisma, type MembershipRole } from '@prisma/client';
import type {
  BusinessContextSummary,
  BusinessInviteItem,
  BusinessMemberItem,
  BusinessOverview,
  CustomerItem,
  CustomerInput,
  IncomingInviteItem,
} from '@george/shared';
import { AppError } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { CryptoService } from '../../infra/crypto.service';
import { PrismaService } from '../../infra/prisma.service';

interface BusinessActor {
  id: string;
  role: string;
}

interface ResolvedContext {
  profileId: string;
  handle: string;
  displayName: string | null;
  role: MembershipRole;
}

const contextInclude = {
  businessProfile: { select: { id: true, handle: true, displayName: true, type: true, userId: true } },
} satisfies Prisma.BusinessMemberInclude;

type MemberWithBusiness = Prisma.BusinessMemberGetPayload<{ include: typeof contextInclude }>;

/**
 * Business dashboard: consent-based customer list (encrypted at rest), staff
 * memberships and invitations to existing accounts.
 *
 * Roles inside a business:
 *  - OWNER: full management of customers and staff.
 *  - STAFF: read-only view of the customer list; every mutation is rejected.
 * All lookups are scoped to the selected business context, so a member of
 * business A can never read or mutate business B's rows by guessing IDs.
 */
@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  /* ----------------------------- Context -------------------------------- */

  private async resolveContext(
    userId: string,
    businessHandle: string | undefined,
  ): Promise<{ contexts: MemberWithBusiness[]; selected: ResolvedContext | null }> {
    const memberships = await this.prisma.businessMember.findMany({
      where: { userId },
      include: contextInclude,
      orderBy: { createdAt: 'asc' },
    });
    const contexts = memberships.filter((m) => m.businessProfile.type === 'BUSINESS');

    if (businessHandle !== undefined) {
      const match = contexts.find((m) => m.businessProfile.handle === businessHandle);
      // Non-members get the same 404 whether the business exists or not.
      if (!match) throw AppError.notFound('BUSINESS_NOT_FOUND');
      return { contexts, selected: toContext(match) };
    }
    if (contexts.length === 0) return { contexts, selected: null };
    const own = contexts.find((m) => m.businessProfile.userId === userId);
    return { contexts, selected: toContext(own ?? contexts[0]) };
  }

  /** Context for mutating or list operations: must belong to a business. */
  private async requireContext(
    actor: BusinessActor,
    businessHandle: string | undefined,
    permission: 'read' | 'manage',
  ): Promise<ResolvedContext> {
    const { selected } = await this.resolveContext(actor.id, businessHandle);
    if (!selected) throw AppError.notFound('BUSINESS_NOT_FOUND');
    if (permission === 'manage' && selected.role !== 'OWNER') {
      throw AppError.forbidden('BUSINESS_READ_ONLY');
    }
    return selected;
  }

  /* ----------------------------- Overview ------------------------------- */

  async overview(actor: BusinessActor, businessHandle: string | undefined): Promise<BusinessOverview> {
    const { contexts, selected } = await this.resolveContext(actor.id, businessHandle);

    let customers: CustomerItem[] = [];
    let members: BusinessMemberItem[] = [];
    let invites: BusinessInviteItem[] = [];
    if (selected) {
      const canManage = selected.role === 'OWNER';
      const [customerRows, memberRows, inviteRows] = await Promise.all([
        this.prisma.businessCustomer.findMany({
          where: { businessProfileId: selected.profileId },
          orderBy: { createdAt: 'desc' },
          take: 500,
        }),
        this.prisma.businessMember.findMany({
          where: { businessProfileId: selected.profileId },
          include: { user: { select: { id: true, profile: { select: { handle: true, displayName: true } } } } },
          orderBy: { createdAt: 'asc' },
        }),
        canManage
          ? this.prisma.businessInvite.findMany({
              where: { businessProfileId: selected.profileId, status: 'PENDING' },
              orderBy: { createdAt: 'desc' },
              include: { invitee: { select: { id: true, profile: { select: { handle: true, displayName: true } } } } },
            })
          : Promise.resolve([]),
      ]);
      customers = customerRows.map((row) => this.toCustomerItem(row));
      members = memberRows.map((member) => ({
        userId: member.user.id,
        label: member.user.profile?.displayName ?? 'Account',
        handle: member.user.profile?.handle ?? null,
        role: member.role,
        joinedAt: member.createdAt.toISOString(),
      }));
      invites = inviteRows.map((invite) => ({
        id: invite.id,
        invitee: {
          userId: invite.invitee.id,
          label: invite.invitee.profile?.displayName ?? 'Account',
          handle: invite.invitee.profile?.handle ?? null,
        },
        status: invite.status,
        createdAt: invite.createdAt.toISOString(),
      }));
    }

    const myInviteRows = await this.prisma.businessInvite.findMany({
      where: { inviteeId: actor.id, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      include: { businessProfile: { select: { handle: true, displayName: true } } },
    });
    const myInvitations: IncomingInviteItem[] = myInviteRows.map((invite) => ({
      id: invite.id,
      business: {
        handle: invite.businessProfile.handle,
        displayName: invite.businessProfile.displayName,
      },
      createdAt: invite.createdAt.toISOString(),
    }));

    const hasBusinessProfile = contexts.some((m) => m.businessProfile.userId === actor.id);

    return {
      hasBusinessProfile,
      membership: selected ? { ...toSummary(selected), canManage: selected.role === 'OWNER' } : null,
      memberships: contexts.map((m) => toSummary(toContext(m))),
      customers,
      members,
      invites,
      myInvitations,
    };
  }

  /* ----------------------------- Customers ------------------------------ */

  async createCustomer(
    actor: BusinessActor,
    businessHandle: string | undefined,
    input: CustomerInput,
  ): Promise<CustomerItem> {
    const context = await this.requireContext(actor, businessHandle, 'manage');
    const now = new Date();
    const notes = input.notes ? input.notes : null;
    const created = await this.prisma.businessCustomer.create({
      data: {
        businessProfileId: context.profileId,
        nameCipher: this.crypto.encrypt(input.name),
        phoneCipher: this.crypto.encrypt(input.phone),
        notesCipher: notes !== null ? this.crypto.encrypt(notes) : null,
        consentGiven: input.consentGiven,
        consentRecordedAt: input.consentGiven ? now : null,
        consentSource: input.consentSource ?? null,
        createdById: actor.id,
      },
    });
    await this.audit.log({
      action: 'CUSTOMER_CREATED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_customer',
      subjectId: created.id,
      metadata: { businessProfileId: context.profileId, consentGiven: input.consentGiven },
    });
    return this.toCustomerItem(created);
  }

  async updateCustomer(
    actor: BusinessActor,
    businessHandle: string | undefined,
    customerId: string,
    input: CustomerInput,
  ): Promise<CustomerItem> {
    const context = await this.requireContext(actor, businessHandle, 'manage');
    const existing = await this.prisma.businessCustomer.findFirst({
      where: { id: customerId, businessProfileId: context.profileId },
    });
    // Customers of other businesses are indistinguishable from missing rows.
    if (!existing) throw AppError.notFound('CUSTOMER_NOT_FOUND');

    const now = new Date();
    const notes = input.notes ? input.notes : null;
    const consentChanged = existing.consentGiven !== input.consentGiven;
    const consentRecordedAt = input.consentGiven
      ? consentChanged || existing.consentRecordedAt === null
        ? now
        : existing.consentRecordedAt
      : null;

    const updated = await this.prisma.businessCustomer.update({
      where: { id: existing.id },
      data: {
        nameCipher: this.crypto.encrypt(input.name),
        phoneCipher: this.crypto.encrypt(input.phone),
        notesCipher: notes !== null ? this.crypto.encrypt(notes) : null,
        consentGiven: input.consentGiven,
        consentRecordedAt,
        consentSource: input.consentSource ?? null,
      },
    });
    await this.audit.log({
      action: 'CUSTOMER_UPDATED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_customer',
      subjectId: updated.id,
      metadata: { businessProfileId: context.profileId, consentGiven: input.consentGiven },
    });
    return this.toCustomerItem(updated);
  }

  async deleteCustomer(
    actor: BusinessActor,
    businessHandle: string | undefined,
    customerId: string,
  ): Promise<{ deleted: true }> {
    const context = await this.requireContext(actor, businessHandle, 'manage');
    const deleted = await this.prisma.businessCustomer.deleteMany({
      where: { id: customerId, businessProfileId: context.profileId },
    });
    if (deleted.count === 0) throw AppError.notFound('CUSTOMER_NOT_FOUND');
    await this.audit.log({
      action: 'CUSTOMER_DELETED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_customer',
      subjectId: customerId,
      metadata: { businessProfileId: context.profileId },
    });
    return { deleted: true };
  }

  /* ------------------------- Staff and invitations ---------------------- */

  async inviteStaff(
    actor: BusinessActor,
    businessHandle: string | undefined,
    phone: string,
  ): Promise<BusinessInviteItem> {
    const context = await this.requireContext(actor, businessHandle, 'manage');
    const invitee = await this.prisma.user.findUnique({
      where: { phone },
      select: { id: true, deletedAt: true, profile: { select: { handle: true, displayName: true } } },
    });
    // Only existing, active accounts can be invited (nothing is sent by SMS
    // here); the response does not reveal any other account details.
    if (!invitee || invitee.deletedAt !== null) throw AppError.notFound('USER_NOT_FOUND');
    if (invitee.id === actor.id) throw AppError.badRequest('CANNOT_INVITE_SELF');

    const alreadyMember = await this.prisma.businessMember.findUnique({
      where: { businessProfileId_userId: { businessProfileId: context.profileId, userId: invitee.id } },
      select: { id: true },
    });
    if (alreadyMember) throw AppError.conflict('ALREADY_MEMBER');

    const pending = await this.prisma.businessInvite.findFirst({
      where: { businessProfileId: context.profileId, inviteeId: invitee.id, status: 'PENDING' },
      select: { id: true },
    });
    if (pending) throw AppError.conflict('INVITE_EXISTS');

    const created = await this.prisma.businessInvite.create({
      data: { businessProfileId: context.profileId, inviteeId: invitee.id, invitedById: actor.id },
      include: { invitee: { select: { id: true, profile: { select: { handle: true, displayName: true } } } } },
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw AppError.conflict('INVITE_EXISTS');
      }
      throw error;
    });
    await this.audit.log({
      action: 'STAFF_INVITED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_invite',
      subjectId: created.id,
      metadata: { businessProfileId: context.profileId, inviteeId: invitee.id },
    });
    return {
      id: created.id,
      invitee: {
        userId: created.invitee.id,
        label: created.invitee.profile?.displayName ?? 'Account',
        handle: created.invitee.profile?.handle ?? null,
      },
      status: created.status,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async revokeInvite(actor: BusinessActor, inviteId: string): Promise<{ revoked: true }> {
    const invite = await this.prisma.businessInvite.findUnique({
      where: { id: inviteId },
      include: { businessProfile: { select: { id: true, userId: true, type: true } } },
    });
    if (!invite || invite.businessProfile.type !== 'BUSINESS') throw AppError.notFound('INVITE_NOT_FOUND');
    // Owner of the business only; non-owners cannot distinguish existing ids.
    if (invite.businessProfile.userId !== actor.id) throw AppError.notFound('INVITE_NOT_FOUND');
    if (invite.status !== 'PENDING') throw AppError.conflict('INVITE_INVALID_STATE');

    await this.prisma.businessInvite.update({
      where: { id: invite.id },
      data: { status: 'REVOKED', respondedAt: new Date() },
    });
    await this.audit.log({
      action: 'STAFF_INVITE_REVOKED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_invite',
      subjectId: invite.id,
      metadata: { businessProfileId: invite.businessProfileId },
    });
    return { revoked: true };
  }

  async respondInvite(
    actor: BusinessActor,
    inviteId: string,
    decision: 'accept' | 'decline',
  ): Promise<{ status: 'ACCEPTED' | 'DECLINED' }> {
    const invite = await this.prisma.businessInvite.findUnique({
      where: { id: inviteId },
      include: { businessProfile: { select: { userId: true, type: true } } },
    });
    // Only the invitee can see or respond to the invitation.
    if (!invite || invite.inviteeId !== actor.id || invite.businessProfile.type !== 'BUSINESS') {
      throw AppError.notFound('INVITE_NOT_FOUND');
    }
    if (invite.status !== 'PENDING') throw AppError.conflict('INVITE_INVALID_STATE');

    const now = new Date();
    if (decision === 'decline') {
      await this.prisma.businessInvite.update({
        where: { id: invite.id },
        data: { status: 'DECLINED', respondedAt: now },
      });
      await this.audit.log({
        action: 'STAFF_INVITE_DECLINED',
        actorId: actor.id,
        actorRole: actor.role,
        subjectType: 'business_invite',
        subjectId: invite.id,
        metadata: { businessProfileId: invite.businessProfileId },
      });
      return { status: 'DECLINED' };
    }

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.businessInvite.updateMany({
        where: { id: invite.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', respondedAt: now },
      });
      if (claimed.count !== 1) throw AppError.conflict('INVITE_INVALID_STATE');
      await tx.businessMember.upsert({
        where: { businessProfileId_userId: { businessProfileId: invite.businessProfileId, userId: actor.id } },
        create: {
          businessProfileId: invite.businessProfileId,
          userId: actor.id,
          role: 'STAFF',
          invitedById: invite.invitedById,
        },
        update: {},
      });
    });
    await this.audit.log({
      action: 'STAFF_INVITE_ACCEPTED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_invite',
      subjectId: invite.id,
      metadata: { businessProfileId: invite.businessProfileId },
    });
    return { status: 'ACCEPTED' };
  }

  async removeStaff(actor: BusinessActor, businessHandle: string | undefined, memberUserId: string): Promise<{ removed: true }> {
    const context = await this.requireContext(actor, businessHandle, 'manage');
    const membership = await this.prisma.businessMember.findUnique({
      where: { businessProfileId_userId: { businessProfileId: context.profileId, userId: memberUserId } },
    });
    if (!membership) throw AppError.notFound('MEMBER_NOT_FOUND');
    // The owner membership row is the anchor of ownership and is never removable here.
    if (membership.role === 'OWNER') throw AppError.conflict('CANNOT_REMOVE_OWNER');

    await this.prisma.businessMember.delete({ where: { id: membership.id } });
    await this.audit.log({
      action: 'STAFF_REMOVED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'business_member',
      subjectId: memberUserId,
      metadata: { businessProfileId: context.profileId },
    });
    return { removed: true };
  }

  /* ------------------------------ Helpers ------------------------------- */

  private toCustomerItem(row: {
    id: string;
    nameCipher: string;
    phoneCipher: string;
    notesCipher: string | null;
    consentGiven: boolean;
    consentRecordedAt: Date | null;
    consentSource: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): CustomerItem {
    return {
      id: row.id,
      name: this.crypto.decrypt(row.nameCipher),
      phone: this.crypto.decrypt(row.phoneCipher),
      notes: row.notesCipher ? this.crypto.decrypt(row.notesCipher) : null,
      consentGiven: row.consentGiven,
      consentRecordedAt: row.consentRecordedAt ? row.consentRecordedAt.toISOString() : null,
      consentSource: row.consentSource,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

function toContext(member: MemberWithBusiness): ResolvedContext {
  return {
    profileId: member.businessProfileId,
    handle: member.businessProfile.handle,
    displayName: member.businessProfile.displayName,
    role: member.role,
  };
}

function toSummary(context: ResolvedContext): BusinessContextSummary {
  return { handle: context.handle, displayName: context.displayName, role: context.role };
}
