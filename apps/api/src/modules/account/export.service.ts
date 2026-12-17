import { Injectable } from '@nestjs/common';
import type { ContactType, Visibility } from '@prisma/client';
import type { AuditLogItem, CustomerItem, ExportPayload } from '@george/shared';
import type { AuthUser } from '../../common/context';
import { AppError } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { CryptoService } from '../../infra/crypto.service';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { AccessService } from '../access/access.service';
import { BlocksService } from '../blocks/blocks';

/**
 * Full export of the data held about the signed-in account. This is the only
 * bulk export in the system and it is limited to the caller's own data.
 * Hidden fields are included here because the export belongs to the owner.
 */
@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly blocks: BlocksService,
  ) {}

  async exportAccount(actor: AuthUser): Promise<ExportPayload> {
    const user = await this.prisma.user.findUnique({
      where: { id: actor.id },
      include: {
        consents: { orderBy: { consentedAt: 'asc' } },
        sessions: { orderBy: { createdAt: 'desc' }, take: 100 },
        profile: {
          include: {
            occupation: { select: { id: true, name: true } },
            organisationType: { select: { id: true, name: true } },
            county: { select: { id: true, name: true, code: true } },
            organisations: {
              orderBy: { sortOrder: 'asc' },
              include: { linkedProfile: { select: { handle: true } } },
            },
            contacts: { orderBy: { sortOrder: 'asc' } },
            statusUpdates: { orderBy: { createdAt: 'desc' }, take: 20 },
          },
        },
      },
    });
    if (!user || user.deletedAt !== null) throw AppError.notFound('ACCOUNT_NOT_FOUND');
    const profile = user.profile;

    const [accessOverview, blockedUsers, memberships, invitesSent] = await Promise.all([
      this.access.overview(actor.id),
      this.blocks.list({ id: actor.id }),
      this.prisma.businessMember.findMany({
        where: { userId: actor.id },
        include: { businessProfile: { select: { handle: true, type: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      profile && profile.type === 'BUSINESS'
        ? this.prisma.businessInvite.findMany({
            where: { businessProfileId: profile.id },
            orderBy: { createdAt: 'desc' },
            include: {
              invitee: { select: { id: true, profile: { select: { handle: true, displayName: true } } } },
            },
          })
        : Promise.resolve([]),
    ]);

    let ownedCustomers: CustomerItem[] = [];
    if (profile && profile.type === 'BUSINESS') {
      const customers = await this.prisma.businessCustomer.findMany({
        where: { businessProfileId: profile.id },
        orderBy: { createdAt: 'asc' },
      });
      ownedCustomers = customers.map((customer) => ({
        id: customer.id,
        name: this.crypto.decrypt(customer.nameCipher),
        phone: this.crypto.decrypt(customer.phoneCipher),
        notes: customer.notesCipher ? this.crypto.decrypt(customer.notesCipher) : null,
        consentGiven: customer.consentGiven,
        consentRecordedAt: customer.consentRecordedAt ? customer.consentRecordedAt.toISOString() : null,
        consentSource: customer.consentSource,
        createdAt: customer.createdAt.toISOString(),
        updatedAt: customer.updatedAt.toISOString(),
      }));
    }

    const auditRows = await this.prisma.auditLog.findMany({
      where: { actorId: actor.id },
      orderBy: { id: 'desc' },
      take: 200,
    });

    let profileExport: ExportPayload['profile'] = null;
    if (profile) {
      const photoUrl = profile.photoObjectKey
        ? await this.storage.signedGetUrl(profile.photoObjectKey)
        : null;
      profileExport = {
        handle: profile.handle,
        type: profile.type,
        status: profile.status,
        displayName: profile.displayName,
        headline: profile.headline,
        occupation: profile.occupation,
        organisationType: profile.organisationType,
        organisations: profile.organisations.map((org) => ({
          name: org.name,
          linkedHandle: org.linkedProfile?.handle ?? null,
        })),
        services: profile.services,
        about: profile.about,
        county: profile.county,
        area: profile.area,
        contacts: profile.contacts.map((contact) => ({
          type: contact.type as ContactType,
          label: contact.label,
          value: this.crypto.decrypt(contact.valueCipher),
          visibility: contact.visibility as Visibility,
        })),
        photoUrl,
        visibilities: {
          displayName: profile.displayNameVis,
          headline: profile.headlineVis,
          occupation: profile.occupationVis,
          organisationType: profile.organisationTypeVis,
          organisations: profile.organisationsVis,
          services: profile.servicesVis,
          about: profile.aboutVis,
          location: profile.locationVis,
          photo: profile.photoVis,
        },
        verifiedBusinessAt: profile.verifiedBusinessAt ? profile.verifiedBusinessAt.toISOString() : null,
        statusHistory: profile.statusUpdates.map((update) => ({
          text: update.text,
          note: update.note,
          createdAt: update.createdAt.toISOString(),
          expiresAt: update.expiresAt.toISOString(),
          clearedAt: update.clearedAt ? update.clearedAt.toISOString() : null,
        })),
        createdAt: profile.createdAt.toISOString(),
        updatedAt: profile.updatedAt.toISOString(),
      };
    }

    await this.audit.log({
      action: 'DATA_EXPORTED',
      actorId: actor.id,
      actorRole: actor.role,
      subjectType: 'user',
      subjectId: actor.id,
    });

    const auditLog: AuditLogItem[] = auditRows.map((row) => ({
      id: row.id.toString(),
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      metadata: (row.metadata as Record<string, unknown> | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        phone: user.phone,
        role: user.role,
        phoneVerifiedAt: user.phoneVerifiedAt ? user.phoneVerifiedAt.toISOString() : null,
        createdAt: user.createdAt.toISOString(),
        consents: user.consents.map((consent) => ({
          policyVersion: consent.policyVersion,
          consentedAt: consent.consentedAt.toISOString(),
        })),
      },
      profile: profileExport,
      accessRequests: { incoming: accessOverview.incoming, outgoing: accessOverview.outgoing },
      blocks: blockedUsers,
      business: {
        ownedCustomers,
        memberships: memberships.map((membership) => ({
          businessHandle: membership.businessProfile.handle,
          role: membership.role,
        })),
        invites: invitesSent.map((invite) => ({
          id: invite.id,
          invitee: {
            userId: invite.invitee.id,
            label: invite.invitee.profile?.displayName ?? 'Account',
            handle: invite.invitee.profile?.handle ?? null,
          },
          status: invite.status,
          createdAt: invite.createdAt.toISOString(),
        })),
      },
      sessions: user.sessions.map((session) => ({
        createdAt: session.createdAt.toISOString(),
        lastSeenAt: session.lastSeenAt.toISOString(),
        revokedAt: session.revokedAt ? session.revokedAt.toISOString() : null,
      })),
      auditLog,
    };
  }
}
