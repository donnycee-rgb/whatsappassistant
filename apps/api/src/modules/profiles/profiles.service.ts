import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type AccessRequestStatus } from '@prisma/client';
import {
  DEFAULT_VISIBILITY,
  LIMITS,
  cleanPlainText,
  cleanTags,
  normalizeContactValue,
  type OnboardingInput,
  type OwnerProfile,
  type ProfileField,
  type ProfileStatus,
  type ProfileType,
  type ProfileUpdateInput,
  type StatusSetInput,
  type Visibility,
  type VisibleProfile,
  type VisibleStatus,
} from '@george/shared';
import { APP_CONFIG } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { AppError } from '../../common/errors';
import { AuditService } from '../../infra/audit.service';
import { CryptoService } from '../../infra/crypto.service';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { VisibilityService, buildSearchText, profileVisibilityInclude } from '../visibility/visibility.service';

const ownerProfileInclude = {
  ...profileVisibilityInclude,
  accessRequests: {
    where: { status: { in: ['PENDING', 'APPROVED'] } },
    select: { status: true },
  },
} satisfies Prisma.ProfileInclude;

type OwnerProfileRow = Prisma.ProfileGetPayload<{ include: typeof ownerProfileInclude }>;

@Injectable()
export class ProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly visibility: VisibilityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /* ----------------------------- Handles --------------------------------- */

  async isHandleAvailable(handle: string, userId: string | null): Promise<boolean> {
    const existing = await this.prisma.profile.findUnique({
      where: { handle },
      select: { userId: true },
    });
    if (!existing) return true;
    return userId !== null && existing.userId === userId;
  }

  /* --------------------------- Onboarding -------------------------------- */

  async createProfile(userId: string, role: string, input: OnboardingInput): Promise<OwnerProfile> {
    const existing = await this.prisma.profile.findUnique({ where: { userId }, select: { id: true } });
    if (existing) throw AppError.conflict('PROFILE_EXISTS');

    const available = await this.isHandleAvailable(input.handle, null);
    if (!available) throw AppError.conflict('HANDLE_TAKEN');

    if (input.occupationId) await this.assertOccupation(input.occupationId);
    if (input.countyId) await this.assertCounty(input.countyId);

    const displayName = cleanPlainText(input.displayName);
    const headline = input.headline ? cleanPlainText(input.headline) || null : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const profile = await tx.profile.create({
        data: {
          userId,
          type: input.type,
          handle: input.handle,
          displayName,
          headline,
          occupationId: input.occupationId ?? null,
          countyId: input.countyId ?? null,
          displayNameVis: DEFAULT_VISIBILITY.displayName,
          headlineVis: DEFAULT_VISIBILITY.headline,
          occupationVis: DEFAULT_VISIBILITY.occupation,
          servicesVis: DEFAULT_VISIBILITY.services,
          aboutVis: DEFAULT_VISIBILITY.about,
          locationVis: DEFAULT_VISIBILITY.location,
          photoVis: DEFAULT_VISIBILITY.photo,
        },
      });
      if (input.type === 'BUSINESS') {
        await tx.businessMember.create({
          data: { businessProfileId: profile.id, userId, role: 'OWNER' },
        });
      }
      const searchText = await this.computeSearchText(tx, profile.id);
      return tx.profile.update({ where: { id: profile.id }, data: { searchText }, include: ownerProfileInclude });
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw AppError.conflict('HANDLE_TAKEN');
      }
      throw error;
    });

    await this.audit.log({
      action: 'PROFILE_CREATED',
      actorId: userId,
      actorRole: role,
      subjectType: 'profile',
      subjectId: created.id,
      metadata: { type: created.type },
    });
    return this.toOwnerProfile(created, userId);
  }

  /* ------------------------------ Owner read ------------------------------ */

  async getOwnerProfile(userId: string): Promise<OwnerProfile> {
    const profile = await this.prisma.profile.findUnique({ where: { userId }, include: ownerProfileInclude });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    return this.toOwnerProfile(profile, userId);
  }

  async loadOwnerProfileOrThrow(userId: string): Promise<OwnerProfileRow> {
    const profile = await this.prisma.profile.findUnique({ where: { userId }, include: ownerProfileInclude });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    return profile;
  }

  /* ------------------------------ Owner update ---------------------------- */

  async updateProfile(userId: string, role: string, input: ProfileUpdateInput): Promise<OwnerProfile> {
    const current = await this.loadOwnerProfileOrThrow(userId);

    if (input.handle !== undefined && input.handle !== current.handle) {
      const available = await this.isHandleAvailable(input.handle, userId);
      if (!available) throw AppError.conflict('HANDLE_TAKEN');
    }
    if (input.occupationId) await this.assertOccupation(input.occupationId);
    if (input.countyId) await this.assertCounty(input.countyId);
    if (input.organisationTypeId) {
      if (current.type !== 'BUSINESS') {
        throw AppError.badRequest('VALIDATION_ERROR', {
          organisationTypeId: 'validation.orgType.notBusiness',
        });
      }
      await this.assertOrganisationType(input.organisationTypeId);
    }

    const organisations = input.organisations
      ? await this.resolveOrganisations(userId, input.organisations)
      : null;
    const contacts = input.contacts
      ? input.contacts.map((contact, index) => {
          const normalized = normalizeContactValue(contact.type, contact.value);
          if (normalized === null) {
            throw AppError.badRequest('VALIDATION_ERROR', {
              [`contacts.${index}.value`]: `validation.contact.${contact.type.toLowerCase()}`,
            });
          }
          return {
            type: contact.type,
            label: contact.label ? cleanPlainText(contact.label) || null : null,
            value: normalized,
            visibility: contact.visibility as Visibility,
            sortOrder: index,
          };
        })
      : null;

    // Determine the next state of publish-relevant fields.
    const nextCountyId = input.countyId !== undefined ? input.countyId : current.countyId;
    const nextOccupationId = input.occupationId !== undefined ? input.occupationId : current.occupationId;
    const nextServices = input.services !== undefined ? cleanTags(input.services) : current.services;
    const nextAbout = input.about !== undefined ? cleanPlainText(input.about) || null : current.about;

    let nextStatus: ProfileStatus | undefined;
    if (input.status !== undefined && input.status !== current.status) {
      // A suspended profile cannot change its own status in either direction;
      // only an admin can restore it. This closes the unpublish-then-republish
      // route around a suspension.
      if (current.status === 'SUSPENDED') throw AppError.forbidden('PROFILE_SUSPENDED');
      if (input.status === 'PUBLISHED') {
        const missing: Record<string, string> = {};
        if (!nextCountyId) missing.countyId = 'validation.required';
        const hasWork =
          Boolean(nextOccupationId) || nextServices.length > 0 || (nextAbout !== null && nextAbout.length >= 20);
        if (!hasWork) missing.occupationId = 'validation.required';
        if (Object.keys(missing).length > 0) {
          throw new AppError(400, 'PROFILE_INCOMPLETE', { fields: missing });
        }
        nextStatus = 'PUBLISHED';
      } else {
        nextStatus = 'DRAFT';
      }
    }

    const data: Prisma.ProfileUncheckedUpdateInput = {};
    if (input.handle !== undefined) data.handle = input.handle;
    if (input.displayName !== undefined) data.displayName = cleanPlainText(input.displayName);
    if (input.headline !== undefined) data.headline = cleanPlainText(input.headline) || null;
    if (input.occupationId !== undefined) data.occupationId = input.occupationId;
    if (input.organisationTypeId !== undefined) data.organisationTypeId = input.organisationTypeId;
    if (input.services !== undefined) data.services = nextServices;
    if (input.about !== undefined) data.about = nextAbout;
    if (input.countyId !== undefined) data.countyId = input.countyId;
    if (input.area !== undefined) data.area = cleanPlainText(input.area) || null;
    if (nextStatus !== undefined) data.status = nextStatus;

    const visColumns: Record<ProfileField, keyof Prisma.ProfileUncheckedUpdateInput> = {
      displayName: 'displayNameVis',
      headline: 'headlineVis',
      occupation: 'occupationVis',
      organisationType: 'organisationTypeVis',
      organisations: 'organisationsVis',
      services: 'servicesVis',
      about: 'aboutVis',
      location: 'locationVis',
      photo: 'photoVis',
    };
    const changedVisibilities: Record<string, { from: Visibility; to: Visibility }> = {};
    const currentVis: Record<ProfileField, Visibility> = {
      displayName: current.displayNameVis,
      headline: current.headlineVis,
      occupation: current.occupationVis,
      organisationType: current.organisationTypeVis,
      organisations: current.organisationsVis,
      services: current.servicesVis,
      about: current.aboutVis,
      location: current.locationVis,
      photo: current.photoVis,
    };
    if (input.visibilities) {
      for (const field of Object.keys(visColumns) as ProfileField[]) {
        const next = input.visibilities[field];
        if (next !== undefined && next !== currentVis[field]) {
          (data as Record<string, unknown>)[visColumns[field]] = next;
          changedVisibilities[field] = { from: currentVis[field], to: next };
        }
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (organisations !== null) {
        await tx.profileOrganisation.deleteMany({ where: { profileId: current.id } });
        if (organisations.length > 0) {
          await tx.profileOrganisation.createMany({
            data: organisations.map((org, index) => ({
              profileId: current.id,
              name: org.name,
              linkedProfileId: org.linkedProfileId,
              sortOrder: index,
            })),
          });
        }
      }
      if (contacts !== null) {
        await tx.profileContact.deleteMany({ where: { profileId: current.id } });
        if (contacts.length > 0) {
          await tx.profileContact.createMany({
            data: contacts.map((contact) => ({
              profileId: current.id,
              type: contact.type,
              label: contact.label,
              valueCipher: this.crypto.encrypt(contact.value),
              visibility: contact.visibility,
              sortOrder: contact.sortOrder,
            })),
          });
        }
      }
      await tx.profile.update({ where: { id: current.id }, data });
      const searchText = await this.computeSearchText(tx, current.id);
      return tx.profile.update({
        where: { id: current.id },
        data: { searchText },
        include: ownerProfileInclude,
      });
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw AppError.conflict('HANDLE_TAKEN');
      }
      throw error;
    });

    const changedFields = Object.keys(input).filter((key) => key !== 'visibilities');
    if (changedFields.length > 0) {
      await this.audit.log({
        action: 'PROFILE_UPDATED',
        actorId: userId,
        actorRole: role,
        subjectType: 'profile',
        subjectId: current.id,
        metadata: { fields: changedFields },
      });
    }
    for (const [field, change] of Object.entries(changedVisibilities)) {
      await this.audit.log({
        action: 'VISIBILITY_CHANGED',
        actorId: userId,
        actorRole: role,
        subjectType: 'profile',
        subjectId: current.id,
        metadata: { field, from: change.from, to: change.to },
      });
    }
    if (nextStatus === 'PUBLISHED' && current.status !== 'PUBLISHED') {
      await this.audit.log({
        action: 'PROFILE_PUBLISHED',
        actorId: userId,
        actorRole: role,
        subjectType: 'profile',
        subjectId: current.id,
      });
    } else if (nextStatus === 'DRAFT' && current.status === 'PUBLISHED') {
      await this.audit.log({
        action: 'PROFILE_UNPUBLISHED',
        actorId: userId,
        actorRole: role,
        subjectType: 'profile',
        subjectId: current.id,
      });
    }

    return this.toOwnerProfile(updated, userId);
  }

  /* ------------------------------ Status ---------------------------------- */

  async setStatus(userId: string, role: string, input: StatusSetInput): Promise<{ activeStatus: VisibleStatus }> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');

    let text: string;
    if (input.presetId) {
      const preset = await this.prisma.statusPreset.findUnique({ where: { id: input.presetId } });
      if (!preset) throw AppError.badRequest('VALIDATION_ERROR', { presetId: 'validation.lookup' });
      text = preset.name;
    } else {
      text = cleanPlainText(input.customText ?? '').slice(0, LIMITS.statusTextMax);
      if (!text) throw AppError.badRequest('VALIDATION_ERROR', { customText: 'validation.status.textRequired' });
    }
    const note = input.note ? cleanPlainText(input.note) || null : null;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + input.durationHours * 60 * 60 * 1000);

    const update = await this.prisma.$transaction(async (tx) => {
      await tx.profileStatusUpdate.updateMany({
        where: { profileId: profile.id, clearedAt: null },
        data: { clearedAt: now },
      });
      return tx.profileStatusUpdate.create({
        data: {
          profileId: profile.id,
          presetId: input.presetId ?? null,
          text,
          note,
          expiresAt,
        },
      });
    });

    await this.audit.log({
      action: 'STATUS_SET',
      actorId: userId,
      actorRole: role,
      subjectType: 'profile',
      subjectId: profile.id,
      metadata: { durationHours: input.durationHours },
    });

    return {
      activeStatus: { text: update.text, note: update.note, expiresAt: update.expiresAt.toISOString() },
    };
  }

  async clearStatus(userId: string, role: string): Promise<{ activeStatus: null }> {
    const profile = await this.prisma.profile.findUnique({ where: { userId }, select: { id: true } });
    if (!profile) throw AppError.notFound('PROFILE_NOT_FOUND');
    await this.prisma.profileStatusUpdate.updateMany({
      where: { profileId: profile.id, clearedAt: null },
      data: { clearedAt: new Date() },
    });
    await this.audit.log({
      action: 'STATUS_CLEARED',
      actorId: userId,
      actorRole: role,
      subjectType: 'profile',
      subjectId: profile.id,
    });
    return { activeStatus: null };
  }

  /* ------------------------------ Public read ------------------------------ */

  async getPublicProfile(handle: string, viewerId: string | null): Promise<VisibleProfile> {
    const result = await this.visibility.viewProfile(handle, viewerId);
    if (!result.visible) throw AppError.notFound('PROFILE_NOT_FOUND');
    return result.visible;
  }

  /** Recomputes the trigram search document after any profile change. */
  async refreshSearchText(profileId: string): Promise<void> {
    const searchText = await this.computeSearchText(this.prisma, profileId);
    await this.prisma.profile.update({ where: { id: profileId }, data: { searchText } });
  }

  async computeSearchText(
    client: Prisma.TransactionClient | PrismaService,
    profileId: string,
  ): Promise<string> {
    const row = await client.profile.findUnique({
      where: { id: profileId },
      include: {
        occupation: { select: { id: true, name: true } },
        organisationType: { select: { id: true, name: true } },
        county: { select: { id: true, name: true, code: true } },
        organisations: { select: { name: true } },
      },
    });
    if (!row) return '';
    return buildSearchText({
      handle: row.handle,
      type: row.type,
      displayName: row.displayName,
      displayNameVis: row.displayNameVis,
      headline: row.headline,
      headlineVis: row.headlineVis,
      occupationVis: row.occupationVis,
      occupation: row.occupation,
      organisationTypeVis: row.organisationTypeVis,
      organisationTypeId: row.organisationTypeId,
      organisationType: row.organisationType,
      services: row.services,
      servicesVis: row.servicesVis,
      organisationsVis: row.organisationsVis,
      organisations: row.organisations,
      county: row.county,
      countyId: row.countyId,
      area: row.area,
      locationVis: row.locationVis,
    });
  }

  /* ------------------------------ Helpers --------------------------------- */

  private async assertOccupation(id: string): Promise<void> {
    const found = await this.prisma.occupation.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw AppError.badRequest('VALIDATION_ERROR', { occupationId: 'validation.lookup' });
  }

  private async assertCounty(id: string): Promise<void> {
    const found = await this.prisma.county.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw AppError.badRequest('VALIDATION_ERROR', { countyId: 'validation.lookup' });
  }

  private async assertOrganisationType(id: string): Promise<void> {
    const found = await this.prisma.organisationType.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw AppError.badRequest('VALIDATION_ERROR', { organisationTypeId: 'validation.lookup' });
  }

  private async resolveOrganisations(
    userId: string,
    organisations: { name: string; linkedHandle?: string | null }[],
  ): Promise<{ name: string; linkedProfileId: string | null }[]> {
    const resolved: { name: string; linkedProfileId: string | null }[] = [];
    for (let index = 0; index < organisations.length; index += 1) {
      const org = organisations[index];
      if (!org) continue;
      const name = cleanPlainText(org.name).slice(0, LIMITS.organisationNameMax);
      let linkedProfileId: string | null = null;
      if (org.linkedHandle) {
        const linked = await this.prisma.profile.findUnique({
          where: { handle: org.linkedHandle },
          select: { id: true, type: true, status: true, userId: true },
        });
        if (
          !linked ||
          linked.type !== 'BUSINESS' ||
          linked.status !== 'PUBLISHED' ||
          linked.userId === userId
        ) {
          throw AppError.badRequest('VALIDATION_ERROR', {
            [`organisations.${index}.linkedHandle`]: 'validation.organisation.link',
          });
        }
        linkedProfileId = linked.id;
      }
      resolved.push({ name, linkedProfileId });
    }
    return resolved;
  }

  async toOwnerProfile(profile: OwnerProfileRow, userId: string): Promise<OwnerProfile> {
    void userId;
    const decryptedContacts = this.visibility.decryptContacts(profile.contacts);
    const photoUrl = profile.photoObjectKey ? await this.storage.signedGetUrl(profile.photoObjectKey) : null;
    const now = new Date();
    const latestStatus = profile.statusUpdates[0];
    const activeStatus: VisibleStatus | null =
      latestStatus && latestStatus.clearedAt === null && latestStatus.expiresAt > now
        ? { text: latestStatus.text, note: latestStatus.note, expiresAt: latestStatus.expiresAt.toISOString() }
        : null;

    let pending = 0;
    let approved = 0;
    for (const request of profile.accessRequests) {
      const status = request.status as AccessRequestStatus;
      if (status === 'PENDING') pending += 1;
      if (status === 'APPROVED') approved += 1;
    }

    return {
      id: profile.id,
      handle: profile.handle,
      type: profile.type as ProfileType,
      status: profile.status as ProfileStatus,
      displayName: profile.displayName,
      headline: profile.headline ?? '',
      occupationId: profile.occupationId,
      organisationTypeId: profile.organisationTypeId,
      organisations: profile.organisations.map((org) => ({
        name: org.name,
        linkedHandle: org.linkedProfile?.handle ?? null,
      })),
      services: [...profile.services],
      about: profile.about ?? '',
      countyId: profile.countyId,
      area: profile.area ?? '',
      photoUrl,
      contacts: profile.contacts.map((contact, index) => ({
        id: contact.id,
        type: contact.type,
        label: contact.label,
        value: decryptedContacts[index]?.value ?? '',
        visibility: contact.visibility,
      })),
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
      activeStatus,
      verifiedPhone: profile.user.phoneVerifiedAt !== null,
      verifiedBusiness: profile.verifiedBusinessAt !== null,
      suspendedAt: profile.suspendedAt ? profile.suspendedAt.toISOString() : null,
      suspendedReason: profile.suspendedReason,
      accessSummary: { pending, approved },
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }
}
