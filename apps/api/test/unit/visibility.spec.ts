import type { ProfileField, Visibility } from '@george/shared';
import {
  approvedContentCount,
  buildPublicSearchCard,
  buildSearchText,
  buildVisibleProfile,
  canSeeField,
  type Relation,
  type SearchCardRow,
  type VisibilityProfileInput,
} from '../../src/modules/visibility/visibility.service';

const FUTURE = new Date('2099-01-01T00:00:00.000Z');
const PAST = new Date('2020-01-01T00:00:00.000Z');
const NOW = new Date('2026-06-01T12:00:00.000Z');

function makeProfile(overrides: Partial<VisibilityProfileInput> = {}): VisibilityProfileInput {
  const profileId = '11111111-1111-4111-8111-111111111111';
  const base: VisibilityProfileInput = {
    id: profileId,
    userId: '22222222-2222-4222-8222-222222222222',
    type: 'PERSON',
    handle: 'amina-tailor',
    status: 'PUBLISHED',
    displayName: 'Amina Wanjiku',
    displayNameVis: 'PUBLIC',
    headline: 'Tailor in Nairobi',
    headlineVis: 'PUBLIC',
    occupationId: '33333333-3333-4333-8333-333333333333',
    occupationVis: 'PUBLIC',
    organisationTypeId: '55555555-5555-4555-8555-555555555555',
    organisationTypeVis: 'PUBLIC',
    organisationsVis: 'PUBLIC',
    services: ['Alterations', 'Kitenge dresses'],
    servicesVis: 'PUBLIC',
    about: 'I sew clothes in Nairobi.',
    aboutVis: 'PUBLIC',
    countyId: '44444444-4444-4444-8444-444444444444',
    area: 'Kilimani',
    locationVis: 'PUBLIC',
    photoObjectKey: 'profiles/p1/photo.webp',
    photoVis: 'PUBLIC',
    searchText: '',
    verifiedBusinessAt: null,
    suspendedAt: null,
    suspendedReason: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    occupation: { id: '33333333-3333-4333-8333-333333333333', name: 'Tailor' },
    organisationType: { id: '55555555-5555-4555-8555-555555555555', name: 'Sole proprietorship' },
    county: { id: '44444444-4444-4444-8444-444444444444', name: 'Nairobi', code: 47 },
    organisations: [
      {
        id: '66666666-6666-4666-8666-666666666666',
        profileId,
        name: 'Ushindi Tailors',
        linkedProfileId: '77777777-7777-4777-8777-777777777777',
        sortOrder: 0,
        linkedProfile: { handle: 'ushindi-tailors', status: 'PUBLISHED', type: 'BUSINESS' },
      },
    ],
    contacts: [
      { type: 'PHONE', label: 'Call', value: '+254712345678', visibility: 'PUBLIC' },
      { type: 'EMAIL', label: 'Email', value: 'amina@example.com', visibility: 'APPROVED' },
      { type: 'WHATSAPP', label: 'WhatsApp', value: '+254712345679', visibility: 'HIDDEN' },
    ],
    statusUpdates: [],
    user: { phoneVerifiedAt: new Date('2026-01-01T00:00:00.000Z'), deletedAt: null },
  };
  return { ...base, ...overrides };
}

const RELATIONS: Relation[] = ['self', 'approved', 'other', 'anonymous'];
const VISIBILITIES: Visibility[] = ['PUBLIC', 'APPROVED', 'HIDDEN'];

function expectedVisible(vis: Visibility, relation: Relation): boolean {
  if (relation === 'self') return true;
  if (vis === 'PUBLIC') return true;
  return vis === 'APPROVED' && relation === 'approved';
}

describe('canSeeField (every visibility x relation combination)', () => {
  const matrix: Record<Visibility, Record<Relation, boolean>> = {
    PUBLIC: { self: true, approved: true, other: true, anonymous: true },
    APPROVED: { self: true, approved: true, other: false, anonymous: false },
    HIDDEN: { self: true, approved: false, other: false, anonymous: false },
  };

  for (const visibility of VISIBILITIES) {
    for (const relation of RELATIONS) {
      it(`${visibility} field for ${relation} viewer -> ${matrix[visibility][relation]}`, () => {
        expect(canSeeField(visibility, relation)).toBe(matrix[visibility][relation]);
      });
    }
  }
});

interface FieldCase {
  field: ProfileField;
  /** Profile override that switches this field's visibility. */
  visOverride: (vis: Visibility) => Partial<VisibilityProfileInput>;
  /** True when the field is present in the returned object. */
  present: (visible: Record<string, unknown>) => boolean;
  /** Value expected when the field is visible. */
  isPopulated: boolean;
  value?: (visible: Record<string, unknown>) => unknown;
  expectedValue?: unknown;
}

const FIELD_CASES: FieldCase[] = [
  {
    field: 'displayName',
    visOverride: (vis) => ({ displayNameVis: vis }),
    present: (visible) => 'displayName' in visible,
    isPopulated: true,
    value: (visible) => visible.displayName,
    expectedValue: 'Amina Wanjiku',
  },
  {
    field: 'headline',
    visOverride: (vis) => ({ headlineVis: vis, headline: 'Tailor in Nairobi' }),
    present: (visible) => 'headline' in visible,
    isPopulated: true,
    value: (visible) => visible.headline,
    expectedValue: 'Tailor in Nairobi',
  },
  {
    field: 'occupation',
    visOverride: (vis) => ({ occupationVis: vis }),
    present: (visible) => 'occupation' in visible,
    isPopulated: true,
    value: (visible) => visible.occupation,
    expectedValue: { id: '33333333-3333-4333-8333-333333333333', name: 'Tailor' },
  },
  {
    field: 'organisationType',
    visOverride: (vis) => ({ organisationTypeVis: vis }),
    present: (visible) => 'organisationType' in visible,
    isPopulated: true,
    value: (visible) => visible.organisationType,
    expectedValue: { id: '55555555-5555-4555-8555-555555555555', name: 'Sole proprietorship' },
  },
  {
    field: 'organisations',
    visOverride: (vis) => ({ organisationsVis: vis }),
    present: (visible) => 'organisations' in visible,
    isPopulated: true,
    value: (visible) => visible.organisations,
    expectedValue: [{ name: 'Ushindi Tailors', linkedHandle: 'ushindi-tailors' }],
  },
  {
    field: 'services',
    visOverride: (vis) => ({ servicesVis: vis }),
    present: (visible) => 'services' in visible,
    isPopulated: true,
    value: (visible) => visible.services,
    expectedValue: ['Alterations', 'Kitenge dresses'],
  },
  {
    field: 'about',
    visOverride: (vis) => ({ aboutVis: vis, about: 'I sew clothes in Nairobi.' }),
    present: (visible) => 'about' in visible,
    isPopulated: true,
    value: (visible) => visible.about,
    expectedValue: 'I sew clothes in Nairobi.',
  },
  {
    field: 'location',
    visOverride: (vis) => ({ locationVis: vis }),
    present: (visible) => 'location' in visible,
    isPopulated: true,
    value: (visible) => visible.location,
    expectedValue: {
      county: { id: '44444444-4444-4444-8444-444444444444', name: 'Nairobi', code: 47 },
      area: 'Kilimani',
    },
  },
  {
    field: 'photo',
    visOverride: (vis) => ({ photoVis: vis, photoObjectKey: 'profiles/p1/photo.webp' }),
    present: (visible) => 'photoUrl' in visible,
    isPopulated: true,
    value: (visible) => visible.photoUrl,
    expectedValue: null,
  },
];

/** Builds a profile where only the target field can be visible. */
function profileWithOnlyFieldVisible(): VisibilityProfileInput {
  return makeProfile({
    displayNameVis: 'HIDDEN',
    headlineVis: 'HIDDEN',
    occupationVis: 'HIDDEN',
    organisationTypeVis: 'HIDDEN',
    organisationsVis: 'HIDDEN',
    servicesVis: 'HIDDEN',
    aboutVis: 'HIDDEN',
    locationVis: 'HIDDEN',
    photoVis: 'HIDDEN',
    contacts: [],
  });
}

describe('buildVisibleProfile - per-field visibility matrix', () => {
  for (const testCase of FIELD_CASES) {
    for (const visibility of VISIBILITIES) {
      for (const relation of RELATIONS) {
        it(`${testCase.field}: ${visibility} field, ${relation} viewer`, () => {
          const base = profileWithOnlyFieldVisible();
          const profile = { ...base, ...testCase.visOverride(visibility) };
          const { visible, photoObjectKey } = buildVisibleProfile({ profile, relation, now: NOW });
          const record = visible as unknown as Record<string, unknown>;
          const allowed = expectedVisible(visibility, relation);

          expect(testCase.present(record)).toBe(allowed);
          if (allowed) {
            if (testCase.value) {
              expect(testCase.value(record)).toEqual(testCase.expectedValue);
            }
            if (testCase.field === 'photo') {
              expect(photoObjectKey).toBe('profiles/p1/photo.webp');
            }
          } else {
            if (testCase.field === 'photo') {
              expect(photoObjectKey).toBeNull();
            }
          }
        });
      }
    }
  }

  it('omits every non-PUBLIC field for an anonymous viewer (no keys, nulls or masks)', () => {
    const profile = makeProfile({
      headlineVis: 'APPROVED',
      occupationVis: 'HIDDEN',
      organisationTypeVis: 'APPROVED',
      organisationsVis: 'HIDDEN',
      servicesVis: 'APPROVED',
      aboutVis: 'HIDDEN',
      locationVis: 'APPROVED',
      photoVis: 'HIDDEN',
    });
    const { visible } = buildVisibleProfile({
      profile,
      relation: 'anonymous',
      now: NOW,
    });
    const record = visible as unknown as Record<string, unknown>;
    expect(record).not.toHaveProperty('headline');
    expect(record).not.toHaveProperty('occupation');
    expect(record).not.toHaveProperty('organisationType');
    expect(record).not.toHaveProperty('organisations');
    expect(record).not.toHaveProperty('services');
    expect(record).not.toHaveProperty('about');
    expect(record).not.toHaveProperty('location');
    expect(record).not.toHaveProperty('photoUrl');
    expect(visible.accessRequestStatus).toBeNull();
    expect(visible.canRequestAccess).toBe(false);
    // contacts remain because one contact is PUBLIC, but only that one is included
    expect(visible.contacts).toEqual([{ type: 'PHONE', label: 'Call', value: '+254712345678' }]);
    expect(visible.displayName).toBe('Amina Wanjiku');
    expect(visible.handle).toBe('amina-tailor');
  });

  it('omits displayName and all approved/hidden fields for another signed-in user', () => {
    const profile = makeProfile({ displayNameVis: 'APPROVED', headlineVis: 'APPROVED' });
    const { visible } = buildVisibleProfile({
      profile,
      relation: 'other',
      now: NOW,
      accessRequestStatus: 'PENDING',
      canRequestAccess: false,
    });
    const record = visible as unknown as Record<string, unknown>;
    expect(record).not.toHaveProperty('displayName');
    expect(record).not.toHaveProperty('headline');
    expect(visible.accessRequestStatus).toBe('PENDING');
    expect(visible.canRequestAccess).toBe(false);
    expect(JSON.stringify(visible)).not.toContain('Amina Wanjiku');
    expect(JSON.stringify(visible)).not.toContain('Tailor in Nairobi');
    expect(JSON.stringify(visible)).not.toContain('amina@example.com');
    expect(JSON.stringify(visible)).not.toContain('+254712345679');
  });

  it('shows approved fields to an approved viewer but never hidden ones', () => {
    const profile = makeProfile({
      headlineVis: 'APPROVED',
      aboutVis: 'APPROVED',
      servicesVis: 'APPROVED',
      photoVis: 'APPROVED',
      displayNameVis: 'HIDDEN',
    });
    const { visible, photoObjectKey } = buildVisibleProfile({
      profile,
      relation: 'approved',
      now: NOW,
      accessRequestStatus: 'APPROVED',
      canRequestAccess: false,
    });
    const record = visible as unknown as Record<string, unknown>;
    expect(visible.viewer).toBe('approved');
    expect(visible.headline).toBe('Tailor in Nairobi');
    expect(visible.about).toBe('I sew clothes in Nairobi.');
    expect(visible.services).toEqual(['Alterations', 'Kitenge dresses']);
    expect(visible.photoUrl).toBeNull();
    expect(photoObjectKey).toBe('profiles/p1/photo.webp');
    expect(record).not.toHaveProperty('displayName');
    expect(JSON.stringify(visible)).not.toContain('Amina Wanjiku');
    expect(JSON.stringify(visible)).not.toContain('+254712345679');
    // public + approved contact are visible; hidden contact is not
    expect(visible.contacts?.map((contact) => contact.type)).toEqual(['PHONE', 'EMAIL']);
    expect(visible.accessRequestStatus).toBe('APPROVED');
  });

  it('gives the owner every field regardless of visibility, without viewer-only keys', () => {
    const profile = makeProfile({
      displayNameVis: 'HIDDEN',
      headlineVis: 'HIDDEN',
      occupationVis: 'HIDDEN',
      organisationTypeVis: 'HIDDEN',
      organisationsVis: 'HIDDEN',
      servicesVis: 'HIDDEN',
      aboutVis: 'HIDDEN',
      locationVis: 'HIDDEN',
      photoVis: 'HIDDEN',
    });
    const { visible, photoObjectKey } = buildVisibleProfile({ profile, relation: 'self', now: NOW });
    const record = visible as unknown as Record<string, unknown>;
    expect(visible.viewer).toBe('self');
    expect(visible.displayName).toBe('Amina Wanjiku');
    expect(visible.headline).toBe('Tailor in Nairobi');
    expect(visible.occupation?.name).toBe('Tailor');
    expect(visible.organisationType?.name).toBe('Sole proprietorship');
    expect(visible.organisations).toHaveLength(1);
    expect(visible.services).toEqual(['Alterations', 'Kitenge dresses']);
    expect(visible.about).toBe('I sew clothes in Nairobi.');
    expect(visible.location?.county.name).toBe('Nairobi');
    expect(visible.photoUrl).toBeNull();
    expect(photoObjectKey).toBe('profiles/p1/photo.webp');
    expect(visible.contacts).toHaveLength(3);
    expect(record).not.toHaveProperty('accessRequestStatus');
    expect(record).not.toHaveProperty('canRequestAccess');
  });

  it('keeps the contacts key for the owner even with no contacts, and omits it for others', () => {
    const profile = makeProfile({ contacts: [] });
    const owner = buildVisibleProfile({ profile, relation: 'self', now: NOW }).visible;
    expect(owner.contacts).toEqual([]);
    for (const relation of ['approved', 'other', 'anonymous'] as Relation[]) {
      const other = buildVisibleProfile({ profile, relation, now: NOW }).visible;
      expect('contacts' in other).toBe(false);
    }
  });

  it('omits the contacts key for other viewers when only restricted contacts exist', () => {
    const profile = makeProfile({
      contacts: [
        { type: 'EMAIL', label: null, value: 'amina@example.com', visibility: 'APPROVED' },
        { type: 'WHATSAPP', label: null, value: '+254712345679', visibility: 'HIDDEN' },
      ],
    });
    const other = buildVisibleProfile({ profile, relation: 'other', now: NOW }).visible;
    expect('contacts' in other).toBe(false);
    expect(JSON.stringify(other)).not.toContain('amina@example.com');
    const approved = buildVisibleProfile({ profile, relation: 'approved', now: NOW }).visible;
    expect(approved.contacts).toEqual([{ type: 'EMAIL', label: null, value: 'amina@example.com' }]);
    const self = buildVisibleProfile({ profile, relation: 'self', now: NOW }).visible;
    expect(self.contacts).toHaveLength(2);
  });

  it('only exposes a linked organisation handle when the linked profile is a published business', () => {
    const profile = makeProfile();
    profile.organisations[0]!.linkedProfile = {
      handle: 'draft-business',
      status: 'DRAFT',
      type: 'BUSINESS',
    };
    let visible = buildVisibleProfile({ profile, relation: 'anonymous', now: NOW }).visible;
    expect(visible.organisations).toEqual([{ name: 'Ushindi Tailors', linkedHandle: null }]);

    profile.organisations[0]!.linkedProfile = {
      handle: 'not-a-business',
      status: 'PUBLISHED',
      type: 'PERSON',
    };
    visible = buildVisibleProfile({ profile, relation: 'anonymous', now: NOW }).visible;
    expect(visible.organisations).toEqual([{ name: 'Ushindi Tailors', linkedHandle: null }]);
  });

  describe('active status', () => {
    const statusRow = {
      id: 'status-1',
      profileId: '11111111-1111-4111-8111-111111111111',
      presetId: null,
      text: 'Available for fittings',
      note: 'Until Friday',
      createdAt: new Date('2026-06-01T10:00:00.000Z'),
      expiresAt: FUTURE,
      clearedAt: null,
    };

    it('includes an unexpired active status for every viewer', () => {
      const profile = makeProfile({ statusUpdates: [statusRow] });
      for (const relation of RELATIONS) {
        const { visible } = buildVisibleProfile({ profile, relation, now: NOW });
        expect(visible.activeStatus).toEqual({
          text: 'Available for fittings',
          note: 'Until Friday',
          expiresAt: FUTURE.toISOString(),
        });
      }
    });

    it('hides expired, cleared and missing statuses', () => {
      const expired = makeProfile({ statusUpdates: [{ ...statusRow, expiresAt: PAST }] });
      expect(buildVisibleProfile({ profile: expired, relation: 'self', now: NOW }).visible.activeStatus).toBeNull();
      const cleared = makeProfile({ statusUpdates: [{ ...statusRow, clearedAt: new Date('2026-06-01T11:00:00.000Z') }] });
      expect(buildVisibleProfile({ profile: cleared, relation: 'self', now: NOW }).visible.activeStatus).toBeNull();
      const none = makeProfile({ statusUpdates: [] });
      expect(buildVisibleProfile({ profile: none, relation: 'self', now: NOW }).visible.activeStatus).toBeNull();
    });
  });
});

describe('approvedContentCount', () => {
  it('counts only populated APPROVED fields and APPROVED contacts', () => {
    const allApproved = makeProfile({
      displayNameVis: 'APPROVED',
      headlineVis: 'APPROVED',
      occupationVis: 'APPROVED',
      organisationTypeVis: 'APPROVED',
      organisationsVis: 'APPROVED',
      servicesVis: 'APPROVED',
      aboutVis: 'APPROVED',
      locationVis: 'APPROVED',
      photoVis: 'APPROVED',
    });
    // 9 profile fields + 1 approved contact
    expect(approvedContentCount(allApproved)).toBe(10);

    const publicOnly = makeProfile({ contacts: [] });
    expect(approvedContentCount(publicOnly)).toBe(0);

    const approvedButEmpty = makeProfile({
      displayNameVis: 'APPROVED',
      headlineVis: 'APPROVED',
      headline: '',
      occupationVis: 'APPROVED',
      occupationId: null,
      occupation: null,
      organisationTypeVis: 'APPROVED',
      organisationTypeId: null,
      organisationType: null,
      organisationsVis: 'APPROVED',
      organisations: [],
      servicesVis: 'APPROVED',
      services: [],
      aboutVis: 'APPROVED',
      about: null,
      locationVis: 'APPROVED',
      countyId: null,
      county: null,
      photoVis: 'APPROVED',
      photoObjectKey: null,
      contacts: [],
    });
    // only displayName has content
    expect(approvedContentCount(approvedButEmpty)).toBe(1);
  });
});

describe('buildSearchText', () => {
  it('includes every PUBLIC field and lowercases the document', () => {
    const profile = {
      ...makeProfile(),
      type: 'BUSINESS' as const,
    };
    const text = buildSearchText(profile);
    expect(text).toBe(text.toLowerCase());
    for (const part of [
      'amina-tailor',
      'business',
      'amina wanjiku',
      'tailor in nairobi',
      'tailor',
      'sole proprietorship',
      'ushindi tailors',
      'alterations',
      'kitenge dresses',
      'nairobi',
      'kilimani',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('amina@example.com');
    expect(text).not.toContain('+254712345678');
  });

  it('never includes APPROVED or HIDDEN field content, only the handle', () => {
    const closed = makeProfile({
      handle: 'amina-k',
      displayNameVis: 'APPROVED',
      headlineVis: 'APPROVED',
      occupationVis: 'HIDDEN',
      organisationTypeVis: 'APPROVED',
      organisationsVis: 'APPROVED',
      servicesVis: 'APPROVED',
      aboutVis: 'APPROVED',
      locationVis: 'HIDDEN',
    });
    const text = buildSearchText(closed);
    expect(text).toBe('amina-k');
    expect(text).not.toContain('amina wanjiku');
    expect(text).not.toContain('tailor');
    expect(text).not.toContain('nairobi');
    expect(text).not.toContain('ushindi');
    expect(text).not.toContain('alterations');
    expect(text).not.toContain('kilimani');
    expect(text).not.toContain('sole proprietorship');
  });
});

function makeSearchRow(overrides: Partial<SearchCardRow> = {}): SearchCardRow {
  const base: SearchCardRow = {
    handle: 'amina-tailor',
    type: 'PERSON',
    displayName: 'Amina Wanjiku',
    displayNameVis: 'PUBLIC',
    headline: 'Tailor in Nairobi',
    headlineVis: 'PUBLIC',
    occupationVis: 'PUBLIC',
    occupation: { name: 'Tailor' },
    services: ['Alterations'],
    servicesVis: 'PUBLIC',
    organisations: [{ name: 'Ushindi Tailors' }],
    organisationsVis: 'PUBLIC',
    locationVis: 'PUBLIC',
    county: { name: 'Nairobi' },
    photoObjectKey: 'profiles/p1/photo.webp',
    photoVis: 'PUBLIC',
    verifiedBusinessAt: null,
  };
  return { ...base, ...overrides };
}

describe('buildPublicSearchCard', () => {
  it('renders every PUBLIC field for a public search card', () => {
    const { card, photoObjectKey } = buildPublicSearchCard(makeSearchRow());
    expect(card).toEqual({
      handle: 'amina-tailor',
      type: 'PERSON',
      verifiedPhone: true,
      verifiedBusiness: false,
      displayName: 'Amina Wanjiku',
      headline: 'Tailor in Nairobi',
      occupationName: 'Tailor',
      services: ['Alterations'],
      organisationNames: ['Ushindi Tailors'],
      countyName: 'Nairobi',
      photoUrl: null,
    });
    expect(photoObjectKey).toBe('profiles/p1/photo.webp');
  });

  it('omits APPROVED and HIDDEN fields entirely, even if the viewer was approved on the profile', () => {
    const row = makeSearchRow({
      displayNameVis: 'APPROVED',
      headlineVis: 'HIDDEN',
      occupationVis: 'APPROVED',
      servicesVis: 'HIDDEN',
      organisationsVis: 'APPROVED',
      locationVis: 'HIDDEN',
      photoVis: 'APPROVED',
    });
    const { card, photoObjectKey } = buildPublicSearchCard(row);
    const record = card as unknown as Record<string, unknown>;
    expect(record).not.toHaveProperty('displayName');
    expect(record).not.toHaveProperty('headline');
    expect(record).not.toHaveProperty('occupationName');
    expect(record).not.toHaveProperty('services');
    expect(record).not.toHaveProperty('organisationNames');
    expect(record).not.toHaveProperty('countyName');
    expect(record).not.toHaveProperty('photoUrl');
    expect(photoObjectKey).toBeNull();
    expect(JSON.stringify(card)).not.toContain('Amina Wanjiku');
    expect(JSON.stringify(card)).not.toContain('Tailor in Nairobi');
    expect(JSON.stringify(card)).not.toContain('Ushindi');
    expect(JSON.stringify(card)).not.toContain('Nairobi');
    expect(JSON.stringify(card)).not.toContain('Alterations');
  });

  it('uses verifiedBusiness from the row for business profiles', () => {
    const { card } = buildPublicSearchCard(
      makeSearchRow({ type: 'BUSINESS', verifiedBusinessAt: new Date('2026-02-01T00:00:00.000Z') }),
    );
    expect(card.type).toBe('BUSINESS');
    expect(card.verifiedBusiness).toBe(true);
  });
});
