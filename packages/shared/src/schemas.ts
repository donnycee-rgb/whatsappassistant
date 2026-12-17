import { z } from 'zod';
import {
  ACCESS_REQUEST_STATUSES,
  CONTACT_TYPES,
  LIMITS,
  PROFILE_STATUSES,
  PROFILE_TYPES,
  REPORT_STATUSES,
  RESERVED_HANDLES,
  ROLES,
  VISIBILITIES,
} from './constants';
import {
  isValidHandle,
  normalizeContactValue,
  normalizeHandle,
  normalizeKenyanPhone,
} from './primitives';

/**
 * Every schema message is an i18n key (e.g. "validation.phone.invalid"), never
 * user-facing prose. The web app maps keys through its message catalogues.
 */

const requiredKey = 'validation.required';

export const visibilitySchema = z.enum(VISIBILITIES, { error: 'validation.visibility' });
export const profileTypeSchema = z.enum(PROFILE_TYPES, { error: 'validation.profileType' });
export const profilePublishStatusSchema = z.enum(['DRAFT', 'PUBLISHED'], {
  error: 'validation.status',
});
export const contactTypeSchema = z.enum(CONTACT_TYPES, { error: 'validation.contact.type' });
export const roleSchema = z.enum(ROLES, { error: 'validation.role' });
export const reportStatusSchema = z.enum(REPORT_STATUSES, { error: 'validation.reportStatus' });
export const accessRequestStatusSchema = z.enum(ACCESS_REQUEST_STATUSES);

export const idSchema = z.uuid({ error: 'validation.id' });

export const phoneSchema = z
  .string({ error: 'validation.phone.required' })
  .trim()
  .min(1, { error: 'validation.phone.required' })
  .max(24, { error: 'validation.phone.invalid' })
  .superRefine((value, ctx) => {
    if (normalizeKenyanPhone(value) === null) {
      ctx.addIssue({ code: 'custom', message: 'validation.phone.invalid' });
    }
  })
  .transform((value) => normalizeKenyanPhone(value) as string);

export const handleSchema = z
  .string({ error: 'validation.handle.required' })
  .trim()
  .min(LIMITS.handleMin, { error: 'validation.handle.length' })
  .max(LIMITS.handleMax, { error: 'validation.handle.length' })
  .transform(normalizeHandle)
  .superRefine((value, ctx) => {
    if (!isValidHandle(value)) {
      ctx.addIssue({ code: 'custom', message: 'validation.handle.invalid' });
      return;
    }
    if (RESERVED_HANDLES.has(value)) {
      ctx.addIssue({ code: 'custom', message: 'validation.handle.reserved' });
    }
  });

export const otpCodeSchema = z
  .string({ error: requiredKey })
  .trim()
  .regex(/^\d{6}$/, { error: 'validation.otp.format' });

export const displayNameSchema = z
  .string({ error: 'validation.displayName.required' })
  .trim()
  .min(LIMITS.displayNameMin, { error: 'validation.displayName.length' })
  .max(LIMITS.displayNameMax, { error: 'validation.displayName.length' });

export const headlineSchema = z
  .string()
  .trim()
  .max(LIMITS.headlineMax, { error: 'validation.headline.max' });

export const serviceTagSchema = z
  .string()
  .trim()
  .min(1, { error: 'validation.services.tag' })
  .max(LIMITS.serviceTagMax, { error: 'validation.services.tag' });

export const servicesSchema = z
  .array(serviceTagSchema)
  .max(LIMITS.servicesMax, { error: 'validation.services.max' });

export const organisationInputSchema = z.strictObject({
  name: z
    .string({ error: 'validation.organisation.name' })
    .trim()
    .min(1, { error: 'validation.organisation.name' })
    .max(LIMITS.organisationNameMax, { error: 'validation.organisation.name' }),
  linkedHandle: handleSchema.nullish(),
});

export const organisationsSchema = z
  .array(organisationInputSchema)
  .max(LIMITS.organisationsMax, { error: 'validation.organisations.max' });

export const contactInputSchema = z
  .strictObject({
    type: contactTypeSchema,
    label: z.string().trim().max(LIMITS.contactLabelMax, { error: 'validation.contact.label' }).optional(),
    value: z
      .string({ error: 'validation.contact.value' })
      .trim()
      .min(1, { error: 'validation.contact.value' })
      .max(LIMITS.contactValueMax, { error: 'validation.contact.value' }),
    visibility: visibilitySchema,
  })
  .superRefine((contact, ctx) => {
    if (normalizeContactValue(contact.type, contact.value) === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: `validation.contact.${contact.type.toLowerCase()}`,
      });
    }
    if (contact.type === 'SOCIAL' && !contact.label) {
      ctx.addIssue({
        code: 'custom',
        path: ['label'],
        message: 'validation.contact.labelRequired',
      });
    }
  });

export const contactsSchema = z
  .array(contactInputSchema)
  .max(LIMITS.contactsMax, { error: 'validation.contacts.max' });

export const visibilityMapSchema = z.strictObject({
  displayName: visibilitySchema.optional(),
  headline: visibilitySchema.optional(),
  occupation: visibilitySchema.optional(),
  organisationType: visibilitySchema.optional(),
  organisations: visibilitySchema.optional(),
  services: visibilitySchema.optional(),
  about: visibilitySchema.optional(),
  location: visibilitySchema.optional(),
  photo: visibilitySchema.optional(),
});

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

export const requestOtpSchema = z.strictObject({
  phone: phoneSchema,
});

export const verifyOtpSchema = z.strictObject({
  phone: phoneSchema,
  code: otpCodeSchema,
});

/* -------------------------------------------------------------------------- */
/* Profiles                                                                   */
/* -------------------------------------------------------------------------- */

export const handleAvailabilityQuerySchema = z.strictObject({
  handle: z.string().trim().min(1, { error: 'validation.handle.required' }).max(LIMITS.handleMax),
});

export const onboardingSchema = z.strictObject({
  type: profileTypeSchema,
  handle: handleSchema,
  displayName: displayNameSchema,
  headline: headlineSchema.optional(),
  occupationId: idSchema.nullish(),
  countyId: idSchema.nullish(),
});

export const profileUpdateSchema = z.strictObject({
  handle: handleSchema.optional(),
  displayName: displayNameSchema.optional(),
  headline: headlineSchema.optional(),
  occupationId: idSchema.nullish(),
  organisationTypeId: idSchema.nullish(),
  organisations: organisationsSchema.optional(),
  services: servicesSchema.optional(),
  about: z.string().trim().max(LIMITS.aboutMax, { error: 'validation.about.max' }).optional(),
  countyId: idSchema.nullish(),
  area: z.string().trim().max(LIMITS.areaMax, { error: 'validation.area.max' }).optional(),
  contacts: contactsSchema.optional(),
  visibilities: visibilityMapSchema.optional(),
  status: profilePublishStatusSchema.optional(),
});

/* -------------------------------------------------------------------------- */
/* Status                                                                     */
/* -------------------------------------------------------------------------- */

export const statusSetSchema = z
  .strictObject({
    presetId: idSchema.optional(),
    customText: z.string().trim().max(LIMITS.statusTextMax, { error: 'validation.status.text' }).optional(),
    note: z.string().trim().max(LIMITS.statusNoteMax, { error: 'validation.status.note' }).optional(),
    durationHours: z
      .number({ error: 'validation.status.duration' })
      .int({ error: 'validation.status.duration' })
      .min(1, { error: 'validation.status.duration' })
      .max(24, { error: 'validation.status.duration' }),
  })
  .superRefine((value, ctx) => {
    const hasPreset = Boolean(value.presetId);
    const hasCustom = Boolean(value.customText && value.customText.length > 0);
    if (!hasPreset && !hasCustom) {
      ctx.addIssue({ code: 'custom', path: ['customText'], message: 'validation.status.textRequired' });
    }
    if (hasPreset && hasCustom) {
      ctx.addIssue({ code: 'custom', path: ['customText'], message: 'validation.status.textExclusive' });
    }
  });

/* -------------------------------------------------------------------------- */
/* Access requests, blocks, reports                                           */
/* -------------------------------------------------------------------------- */

export const accessRequestCreateSchema = z.strictObject({
  message: z.string().trim().max(LIMITS.accessMessageMax, { error: 'validation.access.message' }).optional(),
});

export const blockCreateSchema = z
  .strictObject({
    userId: idSchema.optional(),
    handle: handleSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.userId && !value.handle) {
      ctx.addIssue({ code: 'custom', path: ['userId'], message: requiredKey });
    }
    if (value.userId && value.handle) {
      ctx.addIssue({ code: 'custom', path: ['userId'], message: 'validation.block.exclusive' });
    }
  });

export const reportCreateSchema = z.strictObject({
  reasonId: idSchema,
  details: z.string().trim().max(LIMITS.reportDetailsMax, { error: 'validation.report.details' }).optional(),
});

/* -------------------------------------------------------------------------- */
/* Business customers and staff                                               */
/* -------------------------------------------------------------------------- */

export const customerSchema = z
  .strictObject({
    name: z
      .string({ error: 'validation.customer.name' })
      .trim()
      .min(1, { error: 'validation.customer.name' })
      .max(LIMITS.customerNameMax, { error: 'validation.customer.name' }),
    phone: phoneSchema,
    notes: z.string().trim().max(LIMITS.customerNotesMax, { error: 'validation.customer.notes' }).optional(),
    consentGiven: z.boolean({ error: 'validation.customer.consent' }),
    consentSource: z
      .string()
      .trim()
      .max(LIMITS.consentSourceMax, { error: 'validation.customer.source' })
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.consentGiven && (!value.consentSource || value.consentSource.length < 2)) {
      ctx.addIssue({
        code: 'custom',
        path: ['consentSource'],
        message: 'validation.customer.sourceRequired',
      });
    }
  });

export const staffInviteSchema = z.strictObject({
  phone: phoneSchema,
});

/** Optional ?business=<handle> selector on business endpoints. */
export const businessQuerySchema = z.strictObject({
  business: handleSchema.optional(),
});

/* -------------------------------------------------------------------------- */
/* Admin                                                                      */
/* -------------------------------------------------------------------------- */

export const adminReportResolveSchema = z.strictObject({
  outcome: z.enum(['RESOLVED', 'DISMISSED'], { error: 'validation.admin.outcome' }),
  note: z.string().trim().max(LIMITS.reportNoteMax, { error: 'validation.report.note' }).optional(),
});

export const adminSuspendSchema = z.strictObject({
  reason: z
    .string({ error: 'validation.admin.reason' })
    .trim()
    .min(3, { error: 'validation.admin.reason' })
    .max(LIMITS.orgTypeReasonMax, { error: 'validation.admin.reason' }),
});

export const adminVerifyBusinessSchema = z.strictObject({
  verified: z.boolean({ error: 'validation.admin.verified' }),
});

export const adminAuditActionSchema = z.string().trim().min(1).max(64).optional();

/* -------------------------------------------------------------------------- */
/* Listing / query schemas                                                    */
/* -------------------------------------------------------------------------- */

export const cursorSchema = z.string().min(1).max(LIMITS.cursorMax);

export const searchQuerySchema = z.strictObject({
  q: z
    .string({ error: 'validation.search.query' })
    .trim()
    .min(LIMITS.searchQueryMin, { error: 'validation.search.query' })
    .max(LIMITS.searchQueryMax, { error: 'validation.search.query' }),
  cursor: cursorSchema.optional(),
  countyId: idSchema.optional(),
  occupationId: idSchema.optional(),
});

export const adminReportsQuerySchema = z.strictObject({
  status: reportStatusSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const adminAuditQuerySchema = z.strictObject({
  action: adminAuditActionSchema,
  cursor: cursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const handleParamSchema = z.strictObject({
  handle: handleSchema,
});

export const idParamSchema = z.strictObject({
  id: idSchema,
});

/* -------------------------------------------------------------------------- */
/* Account                                                                    */
/* -------------------------------------------------------------------------- */

export const deleteAccountSchema = z.strictObject({
  confirm: z.literal('DELETE', { error: 'validation.delete.confirm' }),
});

/* -------------------------------------------------------------------------- */
/* Inferred input types                                                       */
/* -------------------------------------------------------------------------- */

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type OnboardingInput = z.infer<typeof onboardingSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type StatusSetInput = z.infer<typeof statusSetSchema>;
export type AccessRequestCreateInput = z.infer<typeof accessRequestCreateSchema>;
export type BlockCreateInput = z.infer<typeof blockCreateSchema>;
export type ReportCreateInput = z.infer<typeof reportCreateSchema>;
export type CustomerInput = z.infer<typeof customerSchema>;
export type StaffInviteInput = z.infer<typeof staffInviteSchema>;
export type AdminReportResolveInput = z.infer<typeof adminReportResolveSchema>;
export type AdminSuspendInput = z.infer<typeof adminSuspendSchema>;
export type AdminVerifyBusinessInput = z.infer<typeof adminVerifyBusinessSchema>;
export type SearchQueryInput = z.infer<typeof searchQuerySchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
