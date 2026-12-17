import { Injectable } from '@nestjs/common';
import type { AccessRequestStatus, Prisma, Visibility } from '@prisma/client';
import type {
  ContactType,
  ProfileField,
  SearchResultItem,
  VisibleContact,
  VisibleProfile,
  VisibleStatus,
} from '@george/shared';
import { PrismaService } from '../../infra/prisma.service';
import { CryptoService } from '../../infra/crypto.service';
import { StorageService } from '../../infra/storage.service';

/**
 * The single visibility service. Every profile read - public page, search
 * cards, approved-field access, exports - obtains field decisions here.
 *
 * Rules:
 *  - self (owner): sees every field.
 *  - PUBLIC fields: visible to everyone.
 *  - APPROVED fields: visible only to a signed-in viewer whose access request
 *    the owner has APPROVED (and has not revoked since).
 *  - HIDDEN fields: visible only to the owner.
 *  - A blocked viewer gets nothing (the caller responds 404).
 *  - Draft or suspended profiles are only visible to the owner.
 * Invisible fields are omitted from payloads entirely, never masked.
 */

export type Relation = 'self' | 'approved' | 'other' | 'anonymous';

export function canSeeField(visibility: Visibility, relation: Relation): boolean {
  if (relation === 'self') return true;
  if (visibility === 'PUBLIC') return true;
  if (visibility === 'APPROVED') return relation === 'approved';
  return false;
}

export const profileVisibilityInclude = {
  occupation: { select: { id: true, name: true } },
  organisationType: { select: { id: true, name: true } },
  county: { select: { id: true, name: true, code: true } },
  organisations: {
    orderBy: { sortOrder: 'asc' },
    include: {
      linkedProfile: { select: { handle: true, status: true, type: true } },
    },
  },
  contacts: { orderBy: { sortOrder: 'asc' } },
  statusUpdates: { where: { clearedAt: null }, orderBy: { createdAt: 'desc' }, take: 1 },
  // deletedAt is checked so accounts inside the deletion grace period are hidden from everyone else.
  user: { select: { phoneVerifiedAt: true, deletedAt: true } },
} satisfies Prisma.ProfileInclude;

export type ProfileForVisibility = Prisma.ProfileGetPayload<{ include: typeof profileVisibilityInclude }>;

export interface DecryptedContact {
  type: ContactType;
  label: string | null;
  value: string;
  visibility: Visibility;
}

export interface VisibilityProfileInput extends Omit<ProfileForVisibility, 'contacts'> {
  contacts: DecryptedContact[];
}

export interface BuildVisibleInput {
  profile: VisibilityProfileInput;
  relation: Relation;
  now: Date;
  accessRequestStatus?: AccessRequestStatus | null;
  canRequestAccess?: boolean;
}

export interface BuildVisibleResult {
  visible: VisibleProfile;
  photoObjectKey: string | null;
}

function activeStatusOf(profile: Pick<ProfileForVisibility, 'statusUpdates'>, now: Date): VisibleStatus | null {
  const update = profile.statusUpdates[0];
  if (!update) return null;
  if (update.clearedAt !== null || update.expiresAt <= now) return null;
  return { text: update.text, note: update.note, expiresAt: update.expiresAt.toISOString() };
}

/**
 * Pure builder: decides each field from its visibility setting and the
 * viewer relation. Fields the viewer may not see are left out of the object.
 */
export function buildVisibleProfile(input: BuildVisibleInput): BuildVisibleResult {
  const { profile, relation, now } = input;
  const visible: VisibleProfile = {
    handle: profile.handle,
    type: profile.type,
    viewer: relation,
    verifiedPhone: profile.user.phoneVerifiedAt !== null,
    verifiedBusiness: profile.verifiedBusinessAt !== null,
  };
  let photoObjectKey: string | null = null;

  if (canSeeField(profile.displayNameVis, relation)) {
    visible.displayName = profile.displayName;
  }
  if (canSeeField(profile.headlineVis, relation)) {
    visible.headline = profile.headline ?? null;
  }
  if (canSeeField(profile.occupationVis, relation)) {
    visible.occupation = profile.occupation ? { id: profile.occupation.id, name: profile.occupation.name } : null;
  }
  if (canSeeField(profile.organisationTypeVis, relation)) {
    visible.organisationType = profile.organisationType
      ? { id: profile.organisationType.id, name: profile.organisationType.name }
      : null;
  }
  if (canSeeField(profile.organisationsVis, relation)) {
    visible.organisations = profile.organisations.map((org) => ({
      name: org.name,
      linkedHandle:
        org.linkedProfile &&
        org.linkedProfile.type === 'BUSINESS' &&
        org.linkedProfile.status === 'PUBLISHED'
          ? org.linkedProfile.handle
          : null,
    }));
  }
  if (canSeeField(profile.servicesVis, relation)) {
    visible.services = [...profile.services];
  }
  if (canSeeField(profile.aboutVis, relation)) {
    visible.about = profile.about ?? null;
  }
  if (canSeeField(profile.locationVis, relation)) {
    visible.location = profile.county
      ? { county: { id: profile.county.id, name: profile.county.name, code: profile.county.code }, area: profile.area ?? null }
      : null;
  }
  if (canSeeField(profile.photoVis, relation)) {
    visible.photoUrl = null;
    photoObjectKey = profile.photoObjectKey ?? null;
  }

  const contacts: VisibleContact[] = [];
  for (const contact of profile.contacts) {
    if (!canSeeField(contact.visibility, relation)) continue;
    contacts.push({ type: contact.type, label: contact.label, value: contact.value });
  }
  if (relation === 'self' || contacts.length > 0) {
    // The owner always sees the list (even when empty). For everyone else the
    // key is omitted entirely unless at least one contact is visible, so the
    // payload never hints at hidden contact details.
    visible.contacts = contacts;
  }

  visible.activeStatus = activeStatusOf(profile, now);

  if (relation !== 'self') {
    visible.accessRequestStatus = input.accessRequestStatus ?? null;
    visible.canRequestAccess = input.canRequestAccess ?? false;
  }
  return { visible, photoObjectKey };
}

/** Number of fields that carry content and are restricted to approved viewers. */
export function approvedContentCount(profile: VisibilityProfileInput): number {
  let count = 0;
  if (profile.displayNameVis === 'APPROVED') count += 1;
  if (profile.headlineVis === 'APPROVED' && profile.headline) count += 1;
  if (profile.occupationVis === 'APPROVED' && profile.occupationId) count += 1;
  if (profile.organisationTypeVis === 'APPROVED' && profile.organisationTypeId) count += 1;
  if (profile.organisationsVis === 'APPROVED' && profile.organisations.length > 0) count += 1;
  if (profile.servicesVis === 'APPROVED' && profile.services.length > 0) count += 1;
  if (profile.aboutVis === 'APPROVED' && profile.about) count += 1;
  if (profile.locationVis === 'APPROVED' && profile.countyId) count += 1;
  if (profile.photoVis === 'APPROVED' && profile.photoObjectKey) count += 1;
  count += profile.contacts.filter((contact) => contact.visibility === 'APPROVED').length;
  return count;
}

/**
 * Builds the trigram-indexed search document. Only PUBLIC fields are included,
 * so hidden and approved-only details can never influence search matches.
 */
export function buildSearchText(
  profile: Pick<
    ProfileForVisibility,
    | 'handle'
    | 'displayName'
    | 'displayNameVis'
    | 'headline'
    | 'headlineVis'
    | 'occupationVis'
    | 'services'
    | 'servicesVis'
    | 'organisationsVis'
    | 'county'
    | 'countyId'
    | 'area'
    | 'locationVis'
    | 'type'
  > & {
    occupation?: { name: string } | null;
    organisationType?: { name: string } | null;
    organisationTypeVis?: Visibility;
    organisationTypeId?: string | null;
    organisations?: { name: string }[];
  },
): string {
  const parts: string[] = [profile.handle];
  if (profile.type === 'BUSINESS') parts.push('business');
  if (profile.displayNameVis === 'PUBLIC') parts.push(profile.displayName);
  if (profile.headlineVis === 'PUBLIC' && profile.headline) parts.push(profile.headline);
  if (profile.occupationVis === 'PUBLIC' && profile.occupation) parts.push(profile.occupation.name);
  if (
    profile.organisationTypeVis === 'PUBLIC' &&
    profile.organisationTypeId &&
    profile.organisationType
  ) {
    parts.push(profile.organisationType.name);
  }
  if (profile.servicesVis === 'PUBLIC') parts.push(...profile.services);
  if (profile.organisationsVis === 'PUBLIC' && profile.organisations) {
    parts.push(...profile.organisations.map((org) => org.name));
  }
  if (profile.locationVis === 'PUBLIC') {
    if (profile.county) parts.push(profile.county.name);
    if (profile.area) parts.push(profile.area);
  }
  return parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface SearchCardRow {
  handle: string;
  type: 'PERSON' | 'BUSINESS';
  displayName: string;
  displayNameVis: Visibility;
  headline: string | null;
  headlineVis: Visibility;
  occupationVis: Visibility;
  occupation: { name: string } | null;
  services: string[];
  servicesVis: Visibility;
  organisations: { name: string }[];
  organisationsVis: Visibility;
  locationVis: Visibility;
  county: { name: string } | null;
  photoObjectKey: string | null;
  photoVis: Visibility;
  verifiedBusinessAt: Date | null;
}

/**
 * Search result card: PUBLIC fields only. Even approved viewers do not get
 * approved-only data in search results; that requires opening the profile.
 */
export function buildPublicSearchCard(row: SearchCardRow): { card: SearchResultItem; photoObjectKey: string | null } {
  const card: SearchResultItem = {
    handle: row.handle,
    type: row.type,
    verifiedPhone: true,
    verifiedBusiness: row.verifiedBusinessAt !== null,
  };
  if (row.displayNameVis === 'PUBLIC') card.displayName = row.displayName;
  if (row.headlineVis === 'PUBLIC') card.headline = row.headline ?? null;
  if (row.occupationVis === 'PUBLIC') card.occupationName = row.occupation?.name ?? null;
  if (row.servicesVis === 'PUBLIC') card.services = [...row.services];
  if (row.organisationsVis === 'PUBLIC') card.organisationNames = row.organisations.map((org) => org.name);
  if (row.locationVis === 'PUBLIC') card.countyName = row.county?.name ?? null;
  let photoObjectKey: string | null = null;
  if (row.photoVis === 'PUBLIC') {
    card.photoUrl = null;
    photoObjectKey = row.photoObjectKey;
  }
  return { card, photoObjectKey };
}

export interface AccessResolution {
  relation: Relation;
  blocked: boolean;
  accessRequestStatus: AccessRequestStatus | null;
}

export interface ViewerProfileResult {
  status: number | null;
  visible: VisibleProfile | null;
}

@Injectable()
export class VisibilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly storage: StorageService,
  ) {}

  decryptContacts(rows: { type: ContactType; label: string | null; valueCipher: string; visibility: Visibility }[]): DecryptedContact[] {
    return rows.map((row) => ({
      type: row.type,
      label: row.label,
      value: this.crypto.decrypt(row.valueCipher),
      visibility: row.visibility,
    }));
  }

  async resolveRelation(
    profile: { id: string; userId: string },
    viewerId: string | null,
  ): Promise<AccessResolution> {
    if (viewerId === profile.userId) {
      return { relation: 'self', blocked: false, accessRequestStatus: null };
    }
    if (!viewerId) {
      return { relation: 'anonymous', blocked: false, accessRequestStatus: null };
    }
    const [block, access] = await Promise.all([
      this.prisma.block.findUnique({
        where: { blockerProfileId_blockedUserId: { blockerProfileId: profile.id, blockedUserId: viewerId } },
        select: { id: true },
      }),
      this.prisma.accessRequest.findFirst({
        where: { profileId: profile.id, requesterId: viewerId },
        orderBy: { createdAt: 'desc' },
        select: { status: true },
      }),
    ]);
    const accessRequestStatus = (access?.status as AccessRequestStatus | undefined) ?? null;
    return {
      relation: accessRequestStatus === 'APPROVED' ? 'approved' : 'other',
      blocked: block !== null,
      accessRequestStatus,
    };
  }

  /**
   * Full profile view for any viewer. Returns { visible: null, status } when
   * the viewer may not see the profile at all (blocked, draft, suspended).
   */
  async viewProfile(handle: string, viewerId: string | null): Promise<ViewerProfileResult> {
    const profile = await this.prisma.profile.findUnique({
      where: { handle },
      include: profileVisibilityInclude,
    });
    if (!profile) return { status: 404, visible: null };
    return this.viewLoadedProfile(profile, viewerId);
  }

  async viewLoadedProfile(profile: ProfileForVisibility, viewerId: string | null): Promise<ViewerProfileResult> {
    const access = await this.resolveRelation(profile, viewerId);
    const isOwner = access.relation === 'self';
    if (access.blocked) return { status: 404, visible: null };
    if (!isOwner && (profile.status !== 'PUBLISHED' || profile.user.deletedAt !== null)) {
      return { status: 404, visible: null };
    }

    const decrypted = this.decryptContacts(profile.contacts);
    const withPlainContacts: VisibilityProfileInput = { ...profile, contacts: decrypted };

    const approvedCount = approvedContentCount(withPlainContacts);
    const canRequestAccess =
      viewerId !== null &&
      !isOwner &&
      profile.status === 'PUBLISHED' &&
      access.relation !== 'approved' &&
      access.accessRequestStatus !== 'PENDING' &&
      approvedCount > 0;

    const now = new Date();
    const { visible, photoObjectKey } = buildVisibleProfile({
      profile: withPlainContacts,
      relation: access.relation,
      now,
      accessRequestStatus: access.accessRequestStatus,
      canRequestAccess,
    });
    if (photoObjectKey) {
      visible.photoUrl = await this.storage.signedGetUrl(photoObjectKey);
    }
    return { status: null, visible };
  }

  /** Builds the authenticated owner's edit view of a loaded profile. */
  async ownerView(profile: ProfileForVisibility): Promise<VisibleProfile> {
    const decrypted = this.decryptContacts(profile.contacts);
    const { visible, photoObjectKey } = buildVisibleProfile({
      profile: { ...profile, contacts: decrypted },
      relation: 'self',
      now: new Date(),
    });
    if (photoObjectKey) {
      visible.photoUrl = await this.storage.signedGetUrl(photoObjectKey);
    }
    return visible;
  }

  /** Signs a photo key if (and only if) the given field visibility allows it. */
  async signedPhotoForVisibility(visibility: Visibility, relation: Relation, key: string | null): Promise<string | null> {
    if (!key) return null;
    if (!canSeeField(visibility, relation)) return null;
    return this.storage.signedGetUrl(key);
  }

  fieldVisible(field: ProfileField, profile: ProfileForVisibility, relation: Relation): boolean {
    switch (field) {
      case 'displayName':
        return canSeeField(profile.displayNameVis, relation);
      case 'headline':
        return canSeeField(profile.headlineVis, relation);
      case 'occupation':
        return canSeeField(profile.occupationVis, relation);
      case 'organisationType':
        return canSeeField(profile.organisationTypeVis, relation);
      case 'organisations':
        return canSeeField(profile.organisationsVis, relation);
      case 'services':
        return canSeeField(profile.servicesVis, relation);
      case 'about':
        return canSeeField(profile.aboutVis, relation);
      case 'location':
        return canSeeField(profile.locationVis, relation);
      case 'photo':
        return canSeeField(profile.photoVis, relation);
      default:
        return false;
    }
  }
}
