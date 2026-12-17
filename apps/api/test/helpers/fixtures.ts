import {
  loadLookupIds,
  signIn,
  type LookupIds,
  type TestApp,
} from './harness';
import type { ProfileUpdateInput } from '@george/shared';

export const OWNER_PHONE = '+254712300101';
export const VIEWER_PHONE = '+254712300102';
export const BYSTANDER_PHONE = '+254712300103';
export const SECOND_OWNER_PHONE = '+254712300104';

export const OWNER_HANDLE = 'amina-tailor';
export const OWNER_DISPLAY_NAME = 'Amina Wanjiku';

/** Unique marker words placed in restricted fields to prove they never leak. */
export const SECRET_WORDS = {
  headline: 'QuokkaHeadline',
  about: 'XylophoneAbout',
  service: 'ZebraService',
  organisation: 'PenguinOrg',
  approvedEmail: 'quokka.detail@example.com',
  hiddenWhatsapp: '+254712345679',
} as const;

export function ownerProfileUpdate(
  lookups: LookupIds,
  overrides: Partial<ProfileUpdateInput> = {},
): ProfileUpdateInput {
  return {
    handle: OWNER_HANDLE,
    displayName: OWNER_DISPLAY_NAME,
    headline: `${SECRET_WORDS.headline} and tailoring`,
    occupationId: lookups.tailorOccupationId,
    organisations: [{ name: `${SECRET_WORDS.organisation} Collective` }],
    services: [SECRET_WORDS.service, 'Kitenge dresses'],
    about: `${SECRET_WORDS.about} I sew clothes in Nairobi.`,
    countyId: lookups.nairobiCountyId,
    area: 'Kilimani',
    contacts: [
      { type: 'PHONE', label: 'Call', value: '+254712345678', visibility: 'PUBLIC' },
      { type: 'EMAIL', label: 'Email', value: SECRET_WORDS.approvedEmail, visibility: 'APPROVED' },
      { type: 'WHATSAPP', label: 'WhatsApp', value: SECRET_WORDS.hiddenWhatsapp, visibility: 'HIDDEN' },
    ],
    visibilities: {
      displayName: 'PUBLIC',
      headline: 'APPROVED',
      occupation: 'PUBLIC',
      organisationType: 'PUBLIC',
      organisations: 'HIDDEN',
      services: 'APPROVED',
      about: 'APPROVED',
      location: 'PUBLIC',
      photo: 'PUBLIC',
    },
    status: 'PUBLISHED',
    ...overrides,
  };
}

export interface OwnerFixture {
  lookups: LookupIds;
  owner: ReturnType<TestApp['client']>;
  userId: string;
  profileId: string;
}

export function expectStatus(
  label: string,
  actual: number,
  expected: number,
  body: unknown,
): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${expected}, got ${actual}: ${JSON.stringify(body)}`);
  }
}

/** Signs in the owner, creates the profile, applies visibility settings and publishes it. */
export async function setupPublishedOwner(
  app: TestApp,
  overrides: Partial<ProfileUpdateInput> = {},
): Promise<OwnerFixture> {
  const setupClient = app.client();
  const lookups = await loadLookupIds(setupClient);
  const owner = app.client();
  const { userId } = await signIn(owner, app.sms, OWNER_PHONE);
  const created = await owner.post<{ id: string }>('/api/v1/profiles', {
    type: 'PERSON',
    handle: overrides.handle ?? OWNER_HANDLE,
    displayName: overrides.displayName ?? OWNER_DISPLAY_NAME,
  });
  expectStatus('create profile', created.status, 201, created.body);
  const updated = await owner.put('/api/v1/me/profile', ownerProfileUpdate(lookups, overrides));
  expectStatus('publish profile', updated.status, 200, updated.body);
  return { lookups, owner, userId, profileId: created.body.id };
}

export function bodyOf<T>(res: { body: unknown }): T {
  return res.body as T;
}
