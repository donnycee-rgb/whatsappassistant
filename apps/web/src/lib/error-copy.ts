/**
 * Maps machine-readable API error codes to translation keys under `errors.*`.
 * Unrecognised codes fall back to a generic message; the UI may show the
 * request id next to it so people can quote it to support.
 */
const ERROR_KEY_MAP: Record<string, string> = {
  AUTH_REQUIRED: 'sessionExpired',
  CSRF_FAILED: 'sessionExpired',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'notFound',
  PROFILE_NOT_FOUND: 'notFound',
  USER_NOT_FOUND: 'notFound',
  CUSTOMER_NOT_FOUND: 'notFound',
  REPORT_NOT_FOUND: 'notFound',
  INVITE_NOT_FOUND: 'notFound',
  MEMBER_NOT_FOUND: 'notFound',
  ACCESS_NOT_FOUND: 'notFound',
  BUSINESS_NOT_FOUND: 'notFound',
  SESSION_NOT_FOUND: 'notFound',
  ACCOUNT_NOT_FOUND: 'notFound',
  RATE_LIMITED: 'rateLimited',
  DAILY_LIMIT_REACHED: 'dailyLimit',
  DEPTH_LIMIT_REACHED: 'depthLimit',
  INVALID_CURSOR: 'expiredResults',
  OTP_INVALID: 'otpInvalid',
  OTP_EXPIRED: 'otpExpired',
  OTP_ATTEMPTS_EXCEEDED: 'otpAttempts',
  SMS_UNAVAILABLE: 'smsUnavailable',
  HANDLE_TAKEN: 'handleTaken',
  PROFILE_EXISTS: 'handleTaken',
  PROFILE_INCOMPLETE: 'profileIncomplete',
  PROFILE_SUSPENDED: 'profileSuspended',
  ACCESS_EXISTS: 'accessExists',
  ACCESS_NOT_AVAILABLE: 'accessNotAvailable',
  ACCESS_INVALID_STATE: 'accessInvalidState',
  CANNOT_REQUEST_OWN: 'cannotRequestOwn',
  REPORT_EXISTS: 'reportExists',
  CANNOT_REPORT_SELF: 'cannotReportSelf',
  REPORT_NOT_OPEN: 'reportNotOpen',
  CANNOT_BLOCK_SELF: 'cannotBlockSelf',
  BUSINESS_READ_ONLY: 'readOnly',
  INVITE_EXISTS: 'inviteExists',
  ALREADY_MEMBER: 'alreadyMember',
  NOT_A_BUSINESS: 'notABusiness',
  CANNOT_REMOVE_OWNER: 'cannotRemoveOwner',
  CANNOT_INVITE_SELF: 'cannotInviteSelf',
  INVITE_INVALID_STATE: 'invalidInviteState',
  UPLOAD_INVALID_TYPE: 'uploadType',
  UPLOAD_TOO_LARGE: 'uploadSize',
  PAYLOAD_TOO_LARGE: 'uploadSize',
  UPLOAD_INVALID: 'uploadInvalid',
  PHOTO_REQUIRED: 'uploadInvalid',
  VALIDATION_ERROR: 'validation',
  BAD_REQUEST: 'validation',
};

export function errorCopyKey(code: string | undefined | null): string {
  if (!code) return 'generic';
  return ERROR_KEY_MAP[code] ?? 'generic';
}
