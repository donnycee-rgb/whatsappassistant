import type {
  AccessRequestStatus,
  ContactType,
  InviteStatus,
  ProfileField,
  ProfileStatus,
  ProfileType,
  ReportStatus,
  Role,
  Visibility,
} from './constants';

/** Error envelope returned by the API. `code` is mapped to copy via i18n. */
export interface ApiErrorBody {
  error: {
    code: string;
    requestId: string;
    fields?: Record<string, string>;
  };
}

export interface LookupCounty {
  id: string;
  code: number;
  name: string;
}

export interface LookupIndustry {
  id: string;
  name: string;
}

export interface LookupOccupation {
  id: string;
  name: string;
  industryId: string;
}

export interface LookupOrganisationType {
  id: string;
  name: string;
}

export interface LookupReportReason {
  id: string;
  code: string;
  name: string;
}

export interface LookupStatusPreset {
  id: string;
  code: string;
  name: string;
}

export interface LookupsResponse {
  counties: LookupCounty[];
  industries: LookupIndustry[];
  occupations: LookupOccupation[];
  organisationTypes: LookupOrganisationType[];
  reportReasons: LookupReportReason[];
  statusPresets: LookupStatusPreset[];
}

export type ViewerRelation = 'anonymous' | 'other' | 'approved' | 'self';

export interface VisibleContact {
  type: ContactType;
  label: string | null;
  value: string;
}

export interface VisibleStatus {
  text: string;
  note: string | null;
  expiresAt: string;
}

/**
 * What a viewer may see of a profile. Fields the viewer is not allowed to see
 * are omitted from the payload entirely (never present as null or masked).
 */
export interface VisibleProfile {
  handle: string;
  type: ProfileType;
  viewer: ViewerRelation;
  verifiedPhone: boolean;
  verifiedBusiness: boolean;
  /** Present only when the field is visible to this viewer. */
  displayName?: string;
  headline?: string | null;
  occupation?: { id: string; name: string } | null;
  organisationType?: { id: string; name: string } | null;
  organisations?: { name: string; linkedHandle: string | null }[];
  services?: string[];
  about?: string | null;
  location?: { county: { id: string; name: string; code: number }; area: string | null } | null;
  photoUrl?: string | null;
  contacts?: VisibleContact[];
  activeStatus?: VisibleStatus | null;
  /** Whether the signed-in viewer may request access to approved fields. */
  canRequestAccess?: boolean;
  /** Status of this viewer's access request, when one exists. */
  accessRequestStatus?: AccessRequestStatus | null;
}

export interface OwnerProfile {
  id: string;
  handle: string;
  type: ProfileType;
  status: ProfileStatus;
  displayName: string;
  headline: string;
  occupationId: string | null;
  organisationTypeId: string | null;
  organisations: { name: string; linkedHandle: string | null }[];
  services: string[];
  about: string;
  countyId: string | null;
  area: string;
  photoUrl: string | null;
  contacts: {
    id: string;
    type: ContactType;
    label: string | null;
    value: string;
    visibility: Visibility;
  }[];
  visibilities: Record<ProfileField, Visibility>;
  activeStatus: VisibleStatus | null;
  verifiedPhone: boolean;
  verifiedBusiness: boolean;
  suspendedAt: string | null;
  suspendedReason: string | null;
  accessSummary: { pending: number; approved: number };
  createdAt: string;
  updatedAt: string;
}

export interface SessionUser {
  id: string;
  phone: string;
  role: Role;
  phoneVerified: boolean;
  createdAt: string;
}

export interface MeResponse {
  user: SessionUser;
  profile: {
    handle: string;
    type: ProfileType;
    status: ProfileStatus;
    displayName: string;
  } | null;
  deletionScheduledAt: string | null;
}

export interface AuthSessionResponse {
  user: SessionUser;
  hasProfile: boolean;
  csrfToken: string;
  restoredFromDeletion: boolean;
}

export interface SessionItem {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface SearchResultItem {
  handle: string;
  type: ProfileType;
  verifiedPhone: boolean;
  verifiedBusiness: boolean;
  displayName?: string;
  headline?: string | null;
  occupationName?: string | null;
  countyName?: string | null;
  services?: string[];
  organisationNames?: string[];
  photoUrl?: string | null;
}

export interface SearchResponse {
  items: SearchResultItem[];
  nextCursor: string | null;
}

export interface IncomingAccessRequest {
  id: string;
  status: AccessRequestStatus;
  message: string | null;
  createdAt: string;
  decidedAt: string | null;
  revokedAt: string | null;
  requester: { userId: string; label: string; handle: string | null };
}

export interface OutgoingAccessRequest {
  id: string;
  status: AccessRequestStatus;
  message: string | null;
  createdAt: string;
  decidedAt: string | null;
  revokedAt: string | null;
  profile: { handle: string; displayName: string | null; type: ProfileType };
}

export interface AccessOverview {
  incoming: IncomingAccessRequest[];
  outgoing: OutgoingAccessRequest[];
}

export interface BlockedUser {
  userId: string;
  label: string;
  handle: string | null;
  blockedAt: string;
}

export interface ReportItem {
  id: string;
  status: ReportStatus;
  reason: string;
  details: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
  reporter: { userId: string | null; label: string };
  profile: {
    id: string;
    handle: string;
    displayName: string;
    type: ProfileType;
    status: ProfileStatus;
    verifiedBusiness: boolean;
  };
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface AuditLogItem {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  subjectType: string | null;
  subjectId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface CustomerItem {
  id: string;
  name: string;
  phone: string;
  notes: string | null;
  consentGiven: boolean;
  consentRecordedAt: string | null;
  consentSource: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessMemberItem {
  userId: string;
  label: string;
  handle: string | null;
  role: 'OWNER' | 'STAFF';
  joinedAt: string | null;
}

export interface BusinessInviteItem {
  id: string;
  invitee: { userId: string; label: string; handle: string | null };
  status: InviteStatus;
  createdAt: string;
}

export interface IncomingInviteItem {
  id: string;
  business: { handle: string; displayName: string | null };
  createdAt: string;
}

export interface BusinessContextSummary {
  handle: string;
  displayName: string | null;
  role: 'OWNER' | 'STAFF';
}

export interface BusinessOverview {
  hasBusinessProfile: boolean;
  /** Context selected for this response (own business first, else a staff membership). */
  membership: (BusinessContextSummary & { canManage: boolean }) | null;
  /** Every business context the user can switch between. */
  memberships: BusinessContextSummary[];
  customers: CustomerItem[];
  members: BusinessMemberItem[];
  invites: BusinessInviteItem[];
  myInvitations: IncomingInviteItem[];
}

export interface ExportPayload {
  exportedAt: string;
  account: {
    id: string;
    phone: string;
    role: Role;
    phoneVerifiedAt: string | null;
    createdAt: string;
    consents: { policyVersion: string; consentedAt: string }[];
  };
  profile: (Record<string, unknown> & { handle: string }) | null;
  accessRequests: {
    incoming: IncomingAccessRequest[];
    outgoing: OutgoingAccessRequest[];
  };
  blocks: BlockedUser[];
  business: {
    ownedCustomers: CustomerItem[];
    memberships: { businessHandle: string; role: string }[];
    invites: BusinessInviteItem[];
  };
  sessions: { createdAt: string; lastSeenAt: string; revokedAt: string | null }[];
  auditLog: AuditLogItem[];
}
