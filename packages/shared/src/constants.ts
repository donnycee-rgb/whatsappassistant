/**
 * Shared constants. These are structural values (enums, limits, reserved
 * names) - never user-facing prose. All user-facing copy lives in the web
 * app's i18n message files.
 */

export const VISIBILITIES = ['PUBLIC', 'APPROVED', 'HIDDEN'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const PROFILE_TYPES = ['PERSON', 'BUSINESS'] as const;
export type ProfileType = (typeof PROFILE_TYPES)[number];

export const PROFILE_STATUSES = ['DRAFT', 'PUBLISHED', 'SUSPENDED'] as const;
export type ProfileStatus = (typeof PROFILE_STATUSES)[number];

export const CONTACT_TYPES = ['PHONE', 'WHATSAPP', 'EMAIL', 'WEBSITE', 'SOCIAL'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

export const ROLES = ['USER', 'STAFF', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const ACCESS_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'DENIED', 'REVOKED'] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];

export const REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const MEMBERSHIP_ROLES = ['OWNER', 'STAFF'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const INVITE_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

/** Profile fields that carry their own visibility setting. Contacts carry visibility per row. */
export const PROFILE_FIELDS = [
  'displayName',
  'headline',
  'occupation',
  'organisationType',
  'organisations',
  'services',
  'about',
  'location',
  'photo',
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

/** Required modes for each profile field (defaults applied when a field is first set). */
export const DEFAULT_VISIBILITY: Record<ProfileField, Visibility> = {
  displayName: 'PUBLIC',
  headline: 'PUBLIC',
  occupation: 'PUBLIC',
  organisationType: 'PUBLIC',
  organisations: 'PUBLIC',
  services: 'PUBLIC',
  about: 'PUBLIC',
  location: 'PUBLIC',
  photo: 'PUBLIC',
};

export const LIMITS = {
  displayNameMin: 2,
  displayNameMax: 80,
  headlineMax: 120,
  organisationNameMax: 80,
  organisationsMax: 5,
  servicesMax: 15,
  serviceTagMax: 40,
  aboutMax: 1000,
  areaMax: 80,
  contactsMax: 8,
  contactLabelMax: 40,
  contactValueMax: 300,
  statusTextMax: 60,
  statusNoteMax: 140,
  accessMessageMax: 200,
  reportDetailsMax: 500,
  reportNoteMax: 300,
  customerNameMax: 80,
  customerNotesMax: 1000,
  consentSourceMax: 80,
  handleMin: 3,
  handleMax: 30,
  searchQueryMin: 2,
  searchQueryMax: 80,
  cursorMax: 512,
  photoMaxBytes: 2 * 1024 * 1024,
  orgTypeReasonMax: 200,
} as const;

/** Handles that would collide with routes or impersonate the platform. */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'about',
  'access',
  'account',
  'admin',
  'api',
  'assets',
  'auth',
  'blocked',
  'business',
  'contact',
  'counties',
  'county',
  'dashboard',
  'directory',
  'docs',
  'explore',
  'george',
  'help',
  'home',
  'legal',
  'login',
  'logout',
  'me',
  'new',
  'null',
  'oauth',
  'onboarding',
  'p',
  'privacy',
  'profile',
  'profiles',
  'root',
  'search',
  'security',
  'settings',
  'signin',
  'signout',
  'signup',
  'staff',
  'static',
  'status',
  'support',
  'system',
  'terms',
  'undefined',
  'verify',
  'verified',
  'www',
]);

export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];

export const SESSION_COOKIE_BASE = 'sid';
export const SESSION_COOKIE_PROD = '__Host-sid';
export const CSRF_COOKIE_BASE = 'csrf';
export const CSRF_COOKIE_PROD = '__Host-csrf';
export const CSRF_HEADER = 'x-csrf-token';

/** All audit actions written to the append-only audit log. */
export const AUDIT_ACTIONS = [
  'AUTH_SIGNUP',
  'AUTH_LOGIN',
  'AUTH_LOGOUT',
  'AUTH_SESSIONS_REVOKED',
  'PROFILE_CREATED',
  'PROFILE_UPDATED',
  'VISIBILITY_CHANGED',
  'PROFILE_PUBLISHED',
  'PROFILE_UNPUBLISHED',
  'PHOTO_UPDATED',
  'PHOTO_REMOVED',
  'STATUS_SET',
  'STATUS_CLEARED',
  'ACCESS_REQUESTED',
  'ACCESS_APPROVED',
  'ACCESS_DENIED',
  'ACCESS_REVOKED',
  'BLOCK_ADDED',
  'BLOCK_REMOVED',
  'REPORT_CREATED',
  'REPORT_RESOLVED',
  'REPORT_DISMISSED',
  'ADMIN_PROFILE_SUSPENDED',
  'ADMIN_PROFILE_RESTORED',
  'ADMIN_BUSINESS_VERIFIED',
  'ADMIN_BUSINESS_UNVERIFIED',
  'ADMIN_ROLE_GRANTED',
  'CUSTOMER_CREATED',
  'CUSTOMER_UPDATED',
  'CUSTOMER_DELETED',
  'STAFF_INVITED',
  'STAFF_INVITE_REVOKED',
  'STAFF_INVITE_ACCEPTED',
  'STAFF_INVITE_DECLINED',
  'STAFF_REMOVED',
  'DATA_EXPORTED',
  'ACCOUNT_DELETION_REQUESTED',
  'ACCOUNT_DELETION_CANCELLED',
  'ACCOUNT_HARD_DELETED',
  'ENCRYPTION_KEYS_ROTATED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
