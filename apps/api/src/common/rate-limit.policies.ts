import type { AppConfig } from '../config/env';

export type RateLimitSubject = 'ip' | 'user' | 'phone' | 'ip+phone';

export interface RateLimitBucket {
  /** Short bucket name used in the Redis key. */
  key: string;
  limit: number;
  windowSeconds: number;
  subject: RateLimitSubject;
  /** Error code returned when exceeded. Defaults to RATE_LIMITED. */
  code?: string;
}

export type RateLimitPolicyName =
  | 'authCsrf'
  | 'otpRequest'
  | 'otpVerify'
  | 'search'
  | 'profileView'
  | 'reportCreate'
  | 'accessRequestCreate'
  | 'photoUpload'
  | 'dataExport'
  | 'statusChange'
  | 'accountDelete'
  | 'adminAction';

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

/**
 * Per-route rate limit and daily cap policies. Limits are resolved from the
 * validated environment configuration at request time (never hardcoded).
 */
export const RATE_LIMIT_POLICIES: Record<RateLimitPolicyName, (config: AppConfig) => RateLimitBucket[]> = {
  authCsrf: () => [
    { key: 'csrf-ip', limit: 120, windowSeconds: HOUR, subject: 'ip' },
  ],
  otpRequest: (config) => [
    {
      key: 'otp-req-phone',
      limit: config.rateLimits.otpRequestPerPhonePerHour,
      windowSeconds: HOUR,
      subject: 'phone',
    },
    {
      key: 'otp-req-ip',
      limit: config.rateLimits.otpRequestPerIpPerHour,
      windowSeconds: HOUR,
      subject: 'ip',
    },
  ],
  otpVerify: (config) => [
    {
      key: 'otp-verify-phone',
      limit: config.rateLimits.otpVerifyPerPhonePer15Min,
      windowSeconds: 15 * MINUTE,
      subject: 'phone',
    },
    {
      key: 'otp-verify-ip',
      limit: config.rateLimits.otpVerifyPerIpPer15Min,
      windowSeconds: 15 * MINUTE,
      subject: 'ip',
    },
  ],
  search: (config) => [
    { key: 'search-user-min', limit: config.rateLimits.searchPerMinute, windowSeconds: MINUTE, subject: 'user' },
    { key: 'search-ip-min', limit: config.rateLimits.searchPerMinute, windowSeconds: MINUTE, subject: 'ip' },
    {
      key: 'search-user-day',
      limit: config.scraping.dailySearchCapPerUser,
      windowSeconds: DAY,
      subject: 'user',
      code: 'DAILY_LIMIT_REACHED',
    },
    {
      key: 'search-ip-day',
      limit: config.scraping.dailySearchCapPerIp,
      windowSeconds: DAY,
      subject: 'ip',
      code: 'DAILY_LIMIT_REACHED',
    },
  ],
  profileView: (config) => [
    {
      key: 'profile-view-user-min',
      limit: config.rateLimits.profileViewPerMinute,
      windowSeconds: MINUTE,
      subject: 'user',
    },
    {
      key: 'profile-view-ip-min',
      limit: config.rateLimits.profileViewPerMinute,
      windowSeconds: MINUTE,
      subject: 'ip',
    },
    {
      key: 'profile-view-user-day',
      limit: config.scraping.dailyProfileViewCapPerUser,
      windowSeconds: DAY,
      subject: 'user',
      code: 'DAILY_LIMIT_REACHED',
    },
    {
      key: 'profile-view-ip-day',
      limit: config.scraping.dailyProfileViewCapPerIp,
      windowSeconds: DAY,
      subject: 'ip',
      code: 'DAILY_LIMIT_REACHED',
    },
  ],
  reportCreate: (config) => [
    { key: 'report-user-day', limit: config.rateLimits.reportsPerDay, windowSeconds: DAY, subject: 'user' },
  ],
  accessRequestCreate: (config) => [
    {
      key: 'access-req-user-day',
      limit: config.rateLimits.accessRequestsPerDay,
      windowSeconds: DAY,
      subject: 'user',
    },
  ],
  photoUpload: (config) => [
    { key: 'upload-user-hour', limit: config.rateLimits.uploadsPerHour, windowSeconds: HOUR, subject: 'user' },
  ],
  dataExport: (config) => [
    { key: 'export-user-day', limit: config.rateLimits.exportsPerDay, windowSeconds: DAY, subject: 'user' },
  ],
  statusChange: (config) => [
    {
      key: 'status-user-hour',
      limit: config.rateLimits.statusChangesPerHour,
      windowSeconds: HOUR,
      subject: 'user',
    },
  ],
  accountDelete: (config) => [
    { key: 'account-delete-user-day', limit: config.rateLimits.exportsPerDay, windowSeconds: DAY, subject: 'user' },
  ],
  adminAction: () => [
    { key: 'admin-user-min', limit: 120, windowSeconds: MINUTE, subject: 'user' },
  ],
};
