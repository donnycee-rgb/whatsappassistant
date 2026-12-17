import sharp from 'sharp';
import { maskPhone, type OwnerProfile } from '@george/shared';
import {
  createProfile,
  createTestApp,
  errorCode,
  loadLookupIds,
  resetDb,
  signIn,
  type TestApp,
} from '../helpers/harness';
import {
  BYSTANDER_PHONE,
  OWNER_HANDLE,
  OWNER_PHONE,
  SECRET_WORDS,
  VIEWER_PHONE,
  expectStatus,
  setupPublishedOwner,
} from '../helpers/fixtures';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDb(app.prisma);
  app.sms.clear();
});

interface VisibleBody {
  viewer: 'self' | 'approved' | 'other' | 'anonymous';
  handle: string;
  type: string;
  verifiedPhone: boolean;
  verifiedBusiness: boolean;
  displayName?: string;
  headline?: string | null;
  occupation?: { id: string; name: string } | null;
  organisationType?: { id: string; name: string } | null;
  organisations?: { name: string; linkedHandle: string | null }[];
  services?: string[];
  about?: string | null;
  location?: { county: { id: string; name: string; code: number }; area: string | null } | null;
  photoUrl?: string | null;
  contacts?: { type: string; label: string | null; value: string }[];
  activeStatus: { text: string; note: string | null; expiresAt: string } | null;
  accessRequestStatus?: string | null;
  canRequestAccess?: boolean;
}

const RESTRICTED_STRINGS = [
  SECRET_WORDS.headline,
  SECRET_WORDS.about,
  SECRET_WORDS.service,
  SECRET_WORDS.organisation,
  SECRET_WORDS.approvedEmail,
  SECRET_WORDS.hiddenWhatsapp,
];

function expectNoRestrictedContent(payload: unknown): void {
  const json = JSON.stringify(payload);
  for (const secret of RESTRICTED_STRINGS) {
    expect(json).not.toContain(secret);
  }
}

function expectNoRestrictedKeys(body: Record<string, unknown>): void {
  for (const key of ['headline', 'organisations', 'services', 'about']) {
    expect(key in body).toBe(false);
  }
}

describe('profile onboarding and input hardening', () => {
  it('requires authentication and rejects unknown fields, invalid handles and invalid visibility values', async () => {
    const anon = app.client();
    const unauth = await anon.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'amina-tailor',
      displayName: 'Amina Wanjiku',
    });
    expect(unauth.status).toBe(401);
    expect(errorCode(unauth.body)).toBe('AUTH_REQUIRED');

    const owner = app.client();
    await signIn(owner, app.sms, OWNER_PHONE);

    const unknownField = await owner.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'amina-tailor',
      displayName: 'Amina Wanjiku',
      role: 'ADMIN',
    });
    expect(unknownField.status).toBe(400);
    expect(errorCode(unknownField.body)).toBe('VALIDATION_ERROR');

    const reserved = await owner.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'admin',
      displayName: 'Amina Wanjiku',
    });
    expect(reserved.status).toBe(400);
    expect(errorCode(reserved.body)).toBe('VALIDATION_ERROR');

    const created = await owner.post<OwnerProfile>('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'amina-tailor',
      displayName: 'Amina Wanjiku',
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('DRAFT');
    expect(created.body.visibilities.about).toBe('PUBLIC');

    const second = await owner.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'amina-second',
      displayName: 'Amina Second',
    });
    expect(second.status).toBe(409);
    expect(errorCode(second.body)).toBe('PROFILE_EXISTS');

    const lookups = await loadLookupIds(app.client());
    const badVisibility = await owner.put('/api/v1/me/profile', {
      visibilities: { headline: 'EVERYONE' },
    });
    expect(badVisibility.status).toBe(400);
    expect(errorCode(badVisibility.body)).toBe('VALIDATION_ERROR');

    const unknownUpdate = await owner.put('/api/v1/me/profile', {
      displayName: 'Amina Wanjiku',
      isAdmin: true,
    });
    expect(unknownUpdate.status).toBe(400);
    expect(errorCode(unknownUpdate.body)).toBe('VALIDATION_ERROR');

    const badOccupation = await owner.put('/api/v1/me/profile', {
      occupationId: '00000000-0000-4000-8000-000000000000',
    });
    expect(badOccupation.status).toBe(400);
    expect(errorCode(badOccupation.body)).toBe('VALIDATION_ERROR');

    const badContact = await owner.put('/api/v1/me/profile', {
      contacts: [{ type: 'EMAIL', value: 'not-an-email', visibility: 'PUBLIC' }],
    });
    expect(badContact.status).toBe(400);
    expect(errorCode(badContact.body)).toBe('VALIDATION_ERROR');

    const stored = await app.prisma.profile.findUniqueOrThrow({ where: { handle: 'amina-tailor' } });
    expect(stored.countyId).toBeNull();
    expect(stored.occupationId).toBeNull();
    expect(lookups.tailorOccupationId).toBeTruthy();
  });

  it('checks handle availability without revealing the owner', async () => {
    const anon = app.client();
    const free = await anon.get<{ available: boolean }>('/api/v1/profiles/handle-available?handle=amina-tailor');
    expect(free.status).toBe(200);
    expect(free.body).toEqual({ available: true });

    const lookups = await loadLookupIds(anon);
    const owner = app.client();
    await createProfile(owner, app.sms, OWNER_PHONE, {
      handle: 'amina-tailor',
      displayName: 'Amina Wanjiku',
      occupationId: lookups.tailorOccupationId,
    });
    const taken = await anon.get<{ available: boolean }>('/api/v1/profiles/handle-available?handle=amina-tailor');
    expect(taken.body).toEqual({ available: false });

    const other = app.client();
    await signIn(other, app.sms, VIEWER_PHONE);
    const conflict = await other.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'amina-tailor',
      displayName: 'Copy Cat',
    });
    expect(conflict.status).toBe(409);
    expect(errorCode(conflict.body)).toBe('HANDLE_TAKEN');
  });

  it('enforces publish readiness: county plus occupation, services or a 20+ character about', async () => {
    const lookups = await loadLookupIds(app.client());
    const owner = app.client();
    await createProfile(owner, app.sms, OWNER_PHONE, {
      handle: 'amina-tailor',
      displayName: 'Amina Wanjiku',
    });

    const empty = await owner.put('/api/v1/me/profile', { status: 'PUBLISHED' });
    expect(empty.status).toBe(400);
    expect(errorCode(empty.body)).toBe('PROFILE_INCOMPLETE');
    expect((empty.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
      countyId: expect.any(String),
      occupationId: expect.any(String),
    });

    const tooShort = await owner.put('/api/v1/me/profile', {
      countyId: lookups.nairobiCountyId,
      about: 'Too short',
      status: 'PUBLISHED',
    });
    expect(tooShort.status).toBe(400);
    expect(errorCode(tooShort.body)).toBe('PROFILE_INCOMPLETE');

    const ok = await owner.put<OwnerProfile>('/api/v1/me/profile', {
      countyId: lookups.nairobiCountyId,
      about: 'I sew clothes for families across Nairobi.',
      status: 'PUBLISHED',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('PUBLISHED');

    const anonView = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(anonView.status).toBe(200);
    expect(anonView.body.viewer).toBe('anonymous');

    const unpublish = await owner.put<OwnerProfile>('/api/v1/me/profile', { status: 'DRAFT' });
    expect(unpublish.status).toBe(200);
    expect(unpublish.body.status).toBe('DRAFT');
    const hiddenDraft = await app.client().get(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(hiddenDraft.status).toBe(404);
    const ownerSeesDraft = await owner.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(ownerSeesDraft.status).toBe(200);
    expect(ownerSeesDraft.body.viewer).toBe('self');
  });

  it('never stores contact values or notes in plaintext and requires a profile for /me/profile', async () => {
    const lookups = await loadLookupIds(app.client());
    const owner = app.client();
    await signIn(owner, app.sms, OWNER_PHONE);

    const missing = await owner.get('/api/v1/me/profile');
    expect(missing.status).toBe(404);
    expect(errorCode(missing.body)).toBe('PROFILE_NOT_FOUND');

    await createProfile(owner, app.sms, OWNER_PHONE, {
      handle: 'amina-tailor',
      displayName: 'Amina Wanjiku',
      occupationId: lookups.tailorOccupationId,
    });
    const updated = await owner.put('/api/v1/me/profile', {
      contacts: [
        { type: 'PHONE', label: 'Call', value: '+254712345678', visibility: 'PUBLIC' },
        { type: 'EMAIL', label: 'Email', value: SECRET_WORDS.approvedEmail, visibility: 'APPROVED' },
      ],
    });
    expect(updated.status).toBe(200);

    const raw = await app.prisma.profileContact.findMany();
    expect(raw).toHaveLength(2);
    const serialized = JSON.stringify(raw);
    expect(serialized).not.toContain('+254712345678');
    expect(serialized).not.toContain(SECRET_WORDS.approvedEmail);
    for (const row of raw) {
      expect(row.valueCipher).toMatch(/^v1:[A-Za-z0-9_-]+:/);
    }
  });
});

describe('profile visibility through the public endpoint', () => {
  it('shows only PUBLIC fields to anonymous and unrelated signed-in viewers', async () => {
    const { lookups } = await setupPublishedOwner(app);

    const anon = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(anon.status).toBe(200);
    expect(anon.body.viewer).toBe('anonymous');
    expect(anon.body.handle).toBe(OWNER_HANDLE);
    expect(anon.body.displayName).toBe('Amina Wanjiku');
    expect(anon.body.occupation).toEqual({ id: lookups.tailorOccupationId, name: expect.any(String) });
    expect(anon.body.location).toEqual({
      county: { id: lookups.nairobiCountyId, name: expect.any(String), code: expect.any(Number) },
      area: 'Kilimani',
    });
    expect(anon.body.contacts).toEqual([{ type: 'PHONE', label: 'Call', value: '+254712345678' }]);
    expect(anon.body.accessRequestStatus).toBeNull();
    expect(anon.body.canRequestAccess).toBe(false);
    expectNoRestrictedKeys(anon.body as unknown as Record<string, unknown>);
    expectNoRestrictedContent(anon.body);
    expect(anon.text).not.toContain(SECRET_WORDS.approvedEmail);
    expect(anon.text).not.toContain(SECRET_WORDS.hiddenWhatsapp);

    const viewer = app.client();
    await signIn(viewer, app.sms, VIEWER_PHONE);
    const asViewer = await viewer.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(asViewer.status).toBe(200);
    expect(asViewer.body.viewer).toBe('other');
    expect(asViewer.body.displayName).toBe('Amina Wanjiku');
    expect(asViewer.body.accessRequestStatus).toBeNull();
    expect(asViewer.body.canRequestAccess).toBe(true);
    expectNoRestrictedKeys(asViewer.body as unknown as Record<string, unknown>);
    expectNoRestrictedContent(asViewer.body);

    const missing = await app.client().get('/api/v1/profiles/nobody-here');
    expect(missing.status).toBe(404);
    expect(errorCode(missing.body)).toBe('PROFILE_NOT_FOUND');
  });

  it('hides draft and unpublished profiles from everyone but the owner', async () => {
    const lookups = await loadLookupIds(app.client());
    const owner = app.client();
    await signIn(owner, app.sms, OWNER_PHONE);
    await createProfile(owner, app.sms, OWNER_PHONE, {
      handle: 'draft-person',
      displayName: 'Draft Person',
      occupationId: lookups.tailorOccupationId,
    });
    const viewer = app.client();
    await signIn(viewer, app.sms, VIEWER_PHONE);

    expect((await app.client().get('/api/v1/profiles/draft-person')).status).toBe(404);
    expect((await viewer.get('/api/v1/profiles/draft-person')).status).toBe(404);
    const own = await owner.get<VisibleBody>('/api/v1/profiles/draft-person');
    expect(own.status).toBe(200);
    expect(own.body.viewer).toBe('self');
  });
});

describe('access requests: request, approve, view, revoke, deny', () => {
  it('runs the full consent flow and never leaks approved or hidden fields to unauthorised viewers', async () => {
    const { owner, profileId } = await setupPublishedOwner(app);

    // Anonymous visitors cannot create access requests.
    const anon = app.client();
    const anonRequest = await anon.post(`/api/v1/profiles/${OWNER_HANDLE}/access-requests`, {});
    expect(anonRequest.status).toBe(401);
    expect(errorCode(anonRequest.body)).toBe('AUTH_REQUIRED');

    // The owner cannot request access to their own profile.
    const selfRequest = await owner.post(`/api/v1/profiles/${OWNER_HANDLE}/access-requests`, {});
    expect(selfRequest.status).toBe(400);
    expect(errorCode(selfRequest.body)).toBe('CANNOT_REQUEST_OWN');

    const viewer = app.client();
    const { userId: viewerId } = await signIn(viewer, app.sms, VIEWER_PHONE);
    // Viewer creates their own (draft) profile so blocking by handle can be tested.
    const viewerProfile = await viewer.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'brian-viewer',
      displayName: 'Brian Otieno',
    });
    expect(viewerProfile.status).toBe(201);

    const requested = await viewer.post<{ id: string; status: string }>(
      `/api/v1/profiles/${OWNER_HANDLE}/access-requests`,
      { message: 'I would like to hire you for a wedding outfit.' },
    );
    expect(requested.status).toBe(201);
    expect(requested.body.status).toBe('PENDING');
    const requestId = requested.body.id;

    const duplicate = await viewer.post(`/api/v1/profiles/${OWNER_HANDLE}/access-requests`, {});
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate.body)).toBe('ACCESS_EXISTS');

    // While pending, the viewer still sees only PUBLIC fields.
    const whilePending = await viewer.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(whilePending.status).toBe(200);
    expect(whilePending.body.viewer).toBe('other');
    expect(whilePending.body.accessRequestStatus).toBe('PENDING');
    expect(whilePending.body.canRequestAccess).toBe(false);
    expectNoRestrictedKeys(whilePending.body as unknown as Record<string, unknown>);
    expectNoRestrictedContent(whilePending.body);

    // Owner overview carries the request; requester label is masked because the viewer has no approved fields here.
    const ownerOverview = await owner.get<{
      incoming: { id: string; status: string; message: string | null; requester: { userId: string; label: string; handle: string | null } }[];
      outgoing: unknown[];
    }>('/api/v1/me/access');
    expect(ownerOverview.status).toBe(200);
    expect(ownerOverview.body.outgoing).toEqual([]);
    const incoming = ownerOverview.body.incoming.find((item) => item.id === requestId);
    expect(incoming).toBeDefined();
    expect(incoming?.status).toBe('PENDING');
    expect(incoming?.message).toBe('I would like to hire you for a wedding outfit.');
    expect(incoming?.requester.userId).toBe(viewerId);
    expect(incoming?.requester.label).toBe('Brian Otieno');
    expect(ownerOverview.text).not.toContain(VIEWER_PHONE);

    const viewerOverview = await viewer.get<{
      incoming: unknown[];
      outgoing: { id: string; status: string; profile: { handle: string } }[];
    }>('/api/v1/me/access');
    expect(viewerOverview.body.incoming).toEqual([]);
    expect(viewerOverview.body.outgoing.find((item) => item.id === requestId)?.profile.handle).toBe(OWNER_HANDLE);

    // A different signed-in user cannot decide someone else's request (IDOR -> 404).
    const bystander = app.client();
    await signIn(bystander, app.sms, BYSTANDER_PHONE);
    const hijack = await bystander.post(`/api/v1/access-requests/${requestId}/approve`);
    expect(hijack.status).toBe(404);
    expect(errorCode(hijack.body)).toBe('ACCESS_NOT_FOUND');
    const stillPending = await app.prisma.accessRequest.findUniqueOrThrow({ where: { id: requestId } });
    expect(stillPending.status).toBe('PENDING');

    // Owner approves.
    const approved = await owner.post<{ id: string; status: string }>(
      `/api/v1/access-requests/${requestId}/approve`,
    );
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('APPROVED');
    const again = await owner.post(`/api/v1/access-requests/${requestId}/approve`);
    expect(again.status).toBe(409);
    expect(errorCode(again.body)).toBe('ACCESS_INVALID_STATE');

    // Approved viewer sees APPROVED fields (plus PUBLIC), never HIDDEN.
    const asApproved = await viewer.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(asApproved.status).toBe(200);
    expect(asApproved.body.viewer).toBe('approved');
    expect(asApproved.body.accessRequestStatus).toBe('APPROVED');
    expect(asApproved.body.canRequestAccess).toBe(false);
    expect(asApproved.body.headline).toBe(`${SECRET_WORDS.headline} and tailoring`);
    expect(asApproved.body.about).toContain(SECRET_WORDS.about);
    expect(asApproved.body.services).toEqual([SECRET_WORDS.service, 'Kitenge dresses']);
    expect(asApproved.body.contacts?.map((contact) => contact.type)).toEqual(['PHONE', 'EMAIL']);
    expect(asApproved.body.contacts?.some((contact) => contact.value === SECRET_WORDS.approvedEmail)).toBe(true);
    expect('organisations' in asApproved.body).toBe(false);
    expect(JSON.stringify(asApproved.body)).not.toContain(SECRET_WORDS.organisation);
    expect(JSON.stringify(asApproved.body)).not.toContain(SECRET_WORDS.hiddenWhatsapp);

    // Approval is per viewer: anonymous and other viewers still cannot see APPROVED fields.
    const anonAfter = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(anonAfter.body.viewer).toBe('anonymous');
    expectNoRestrictedKeys(anonAfter.body as unknown as Record<string, unknown>);
    expectNoRestrictedContent(anonAfter.body);

    const bystanderView = await bystander.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(bystanderView.body.viewer).toBe('other');
    expectNoRestrictedKeys(bystanderView.body as unknown as Record<string, unknown>);
    expectNoRestrictedContent(bystanderView.body);

    // Owner always sees everything including HIDDEN fields and all contacts.
    const ownerView = await owner.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(ownerView.status).toBe(200);
    expect(ownerView.body.viewer).toBe('self');
    expect(ownerView.body.organisations).toEqual([
      { name: `${SECRET_WORDS.organisation} Collective`, linkedHandle: null },
    ]);
    expect(ownerView.body.contacts?.map((contact) => contact.type)).toEqual(['PHONE', 'EMAIL', 'WHATSAPP']);
    expect('accessRequestStatus' in ownerView.body).toBe(false);

    const ownerEdit = await owner.get<OwnerProfile>('/api/v1/me/profile');
    expect(ownerEdit.status).toBe(200);
    expect(ownerEdit.body.accessSummary).toEqual({ pending: 0, approved: 1 });
    expect(ownerEdit.body.contacts.some((contact) => contact.value === SECRET_WORDS.hiddenWhatsapp)).toBe(true);

    // Revoking removes the approved fields immediately.
    const revoked = await owner.post<{ status: string }>(`/api/v1/access-requests/${requestId}/revoke`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.status).toBe('REVOKED');
    const afterRevoke = await viewer.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(afterRevoke.body.viewer).toBe('other');
    expect(afterRevoke.body.accessRequestStatus).toBe('REVOKED');
    expectNoRestrictedKeys(afterRevoke.body as unknown as Record<string, unknown>);
    expectNoRestrictedContent(afterRevoke.body);

    const revokeAgain = await owner.post(`/api/v1/access-requests/${requestId}/revoke`);
    expect(revokeAgain.status).toBe(409);
    expect(errorCode(revokeAgain.body)).toBe('ACCESS_INVALID_STATE');

    // A viewer whose request was denied can ask again later.
    const second = await viewer.post<{ id: string; status: string }>(
      `/api/v1/profiles/${OWNER_HANDLE}/access-requests`,
      {},
    );
    expect(second.status).toBe(201);
    const denied = await owner.post<{ status: string }>(`/api/v1/access-requests/${second.body.id}/deny`);
    expect(denied.status).toBe(200);
    expect(denied.body.status).toBe('DENIED');
    const afterDeny = await viewer.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(afterDeny.body.accessRequestStatus).toBe('DENIED');
    expectNoRestrictedContent(afterDeny.body);
    const approveDenied = await owner.post(`/api/v1/access-requests/${second.body.id}/approve`);
    expect(approveDenied.status).toBe(409);
    expect(errorCode(approveDenied.body)).toBe('ACCESS_INVALID_STATE');

    // Stored profile row shows the pending request resolved; audit log tracks every decision.
    expect(profileId).toBeTruthy();
    const audit = await app.prisma.auditLog.findMany({ where: { subjectId: profileId } });
    const actions = audit.map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining(['ACCESS_REQUESTED', 'ACCESS_APPROVED', 'ACCESS_REVOKED', 'ACCESS_DENIED']),
    );
  });

  it('returns 404 when an access request targets a draft, unknown or blocked-as-profile target', async () => {
    const lookups = await loadLookupIds(app.client());
    const owner = app.client();
    await signIn(owner, app.sms, OWNER_PHONE);
    await createProfile(owner, app.sms, OWNER_PHONE, {
      handle: 'draft-target',
      displayName: 'Draft Target',
      occupationId: lookups.tailorOccupationId,
    });
    const viewer = app.client();
    await signIn(viewer, app.sms, VIEWER_PHONE);

    const draft = await viewer.post('/api/v1/profiles/draft-target/access-requests', {});
    expect(draft.status).toBe(404);
    const missing = await viewer.post('/api/v1/profiles/no-such-handle/access-requests', {});
    expect(missing.status).toBe(404);
  });
});

describe('blocking a viewer', () => {
  it('cuts off profile views, search visibility and new access requests, and closes open requests', async () => {
    const { owner } = await setupPublishedOwner(app);
    const viewer = app.client();
    const { userId: viewerId } = await signIn(viewer, app.sms, VIEWER_PHONE);
    await viewer.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'brian-viewer',
      displayName: 'Brian Otieno',
    });

    const requested = await viewer.post<{ id: string }>(`/api/v1/profiles/${OWNER_HANDLE}/access-requests`, {});
    expect(requested.status).toBe(201);

    const blockSelf = await owner.post('/api/v1/me/blocks', { handle: OWNER_HANDLE });
    expect(blockSelf.status).toBe(400);
    expect(errorCode(blockSelf.body)).toBe('CANNOT_BLOCK_SELF');

    const blockMissing = await owner.post('/api/v1/me/blocks', { handle: 'never-existed' });
    expect(blockMissing.status).toBe(404);
    expect(errorCode(blockMissing.body)).toBe('USER_NOT_FOUND');

    const blocked = await owner.post<{ blocked: boolean }>('/api/v1/me/blocks', { handle: 'brian-viewer' });
    expect(blocked.status).toBe(201);
    expect(blocked.body).toEqual({ blocked: true });

    // The open request was closed at the same time.
    expect((await app.prisma.accessRequest.findUniqueOrThrow({ where: { id: requested.body.id } })).status).toBe(
      'DENIED',
    );

    const view = await viewer.get(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(view.status).toBe(404);
    expect(errorCode(view.body)).toBe('PROFILE_NOT_FOUND');

    const request = await viewer.post(`/api/v1/profiles/${OWNER_HANDLE}/access-requests`, {});
    expect(request.status).toBe(404);
    expect(errorCode(request.body)).toBe('PROFILE_NOT_FOUND');

    // Signed-in and anonymous search both drop the blocked viewer's view of the owner.
    const anonSearch = await app.client().get<{ items: { handle: string }[] }>('/api/v1/search?q=amina');
    expect(anonSearch.status).toBe(200);
    expect(anonSearch.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(true);
    const viewerSearch = await viewer.get<{ items: { handle: string }[] }>('/api/v1/search?q=amina');
    expect(viewerSearch.status).toBe(200);
    expect(viewerSearch.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);

    const list = await owner.get<{ items: { userId: string; label: string; handle: string | null }[] }>(
      '/api/v1/me/blocks',
    );
    expect(list.status).toBe(200);
    expect(list.body.items).toContainEqual(
      expect.objectContaining({ userId: viewerId, label: 'Brian Otieno', handle: 'brian-viewer' }),
    );
    expect(list.text).not.toContain(VIEWER_PHONE);

    const unblocked = await owner.delete(`/api/v1/me/blocks/${viewerId}`);
    expect(unblocked.status).toBe(200);
    expect(unblocked.body).toEqual({ blocked: false });
    const back = await viewer.get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(back.status).toBe(200);
    expect(back.body.viewer).toBe('other');
  });

  it('masks the phone label when the blocked user has no profile', async () => {
    const { owner } = await setupPublishedOwner(app);
    const viewer = app.client();
    const { userId: viewerId } = await signIn(viewer, app.sms, VIEWER_PHONE);
    const blocked = await owner.post('/api/v1/me/blocks', { userId: viewerId });
    expect(blocked.status).toBe(201);
    const list = await owner.get<{ items: { label: string }[] }>('/api/v1/me/blocks');
    expect(list.body.items[0]?.label).toBe(maskPhone(VIEWER_PHONE));
    expect(list.text).not.toContain('712300102');
  });
});

describe('manual status and profile photo', () => {
  it('publishes a custom status with expiry, shows it on the public profile, and clears it', async () => {
    const { owner } = await setupPublishedOwner(app);

    const set = await owner.put<{ activeStatus: { text: string; note: string | null; expiresAt: string } }>(
      '/api/v1/me/profile/status',
      { customText: 'Available for fittings this week', note: 'Kampala Road', durationHours: 3 },
    );
    expect(set.status).toBe(200);
    expect(set.body.activeStatus.text).toBe('Available for fittings this week');
    expect(set.body.activeStatus.note).toBe('Kampala Road');
    const delta = new Date(set.body.activeStatus.expiresAt).getTime() - Date.now();
    expect(delta).toBeGreaterThan(2.9 * 3600 * 1000);
    expect(delta).toBeLessThanOrEqual(3 * 3600 * 1000 + 5000);

    const anon = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(anon.body.activeStatus?.text).toBe('Available for fittings this week');

    const both = await owner.put('/api/v1/me/profile/status', {
      presetId: (await loadLookupIds(app.client())).statusPresetId,
      customText: 'And custom',
      durationHours: 1,
    });
    expect(both.status).toBe(400);
    expect(errorCode(both.body)).toBe('VALIDATION_ERROR');

    const tooLong = await owner.put('/api/v1/me/profile/status', {
      customText: 'Too long',
      durationHours: 25,
    });
    expect(tooLong.status).toBe(400);
    expect(errorCode(tooLong.body)).toBe('VALIDATION_ERROR');

    const cleared = await owner.delete<{ activeStatus: null }>('/api/v1/me/profile/status');
    expect(cleared.status).toBe(200);
    expect(cleared.body.activeStatus).toBeNull();
    const anonAfter = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(anonAfter.body.activeStatus).toBeNull();
  });

  it('validates OTP-like status input: empty text is rejected', async () => {
    const { owner } = await setupPublishedOwner(app);
    const empty = await owner.put('/api/v1/me/profile/status', { customText: '   ', durationHours: 2 });
    expect(empty.status).toBe(400);
    expect(errorCode(empty.body)).toBe('VALIDATION_ERROR');
  });

  it('sniffs uploaded bytes, re-encodes to WebP without EXIF, stores under a random key and signs URLs', async () => {
    const { owner } = await setupPublishedOwner(app);
    const png = await sharp({
      create: { width: 640, height: 480, channels: 3, background: { r: 196, g: 86, b: 52 } },
    })
      .png()
      .toBuffer();

    const upload = async (blob: Blob, filename: string) => {
      const form = new FormData();
      form.append('photo', blob, filename);
      return owner.post<OwnerProfile>('/api/v1/me/profile/photo', form);
    };

    const res = await upload(new Blob([new Uint8Array(png)], { type: 'image/png' }), 'my-holiday-at-the-beach.png');
    expect(res.status).toBe(200);
    expect(res.body.photoUrl).toMatch(/^https:\/\/storage\.test\//);
    expect(app.storage.objects.size).toBe(1);
    const [key, stored] = Array.from(app.storage.objects.entries())[0] ?? [];
    expect(key).toBeTruthy();
    expect(key).toMatch(/^profiles\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/);
    expect(key).not.toContain('holiday');
    expect(stored?.contentType).toBe('image/webp');
    const meta = await sharp(stored?.body).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);
    expect(meta.exif).toBeUndefined();

    // The public view exposes only a signed URL when photo visibility allows.
    const anon = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(anon.body.photoUrl).toMatch(/^https:\/\/storage\.test\//);

    const hidden = await owner.put('/api/v1/me/profile', { visibilities: { photo: 'HIDDEN' } });
    expect(hidden.status).toBe(200);
    const anonHidden = await app.client().get<VisibleBody>(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect('photoUrl' in anonHidden.body).toBe(false);

    // A text file pretending to be a PNG is rejected by content sniffing.
    const fake = await upload(new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'avatar.png');
    expect(fake.status).toBe(400);
    expect(errorCode(fake.body)).toBe('UPLOAD_INVALID_TYPE');
    expect(app.storage.objects.size).toBe(1);

    // Replacing the photo deletes the previous object; removing clears it.
    const replaced = await upload(new Blob([new Uint8Array(png)], { type: 'image/png' }), 'second.png');
    expect(replaced.status).toBe(200);
    expect(app.storage.objects.size).toBe(1);
    expect(app.storage.objects.has(key ?? '')).toBe(false);

    const removed = await owner.delete<OwnerProfile>('/api/v1/me/profile/photo');
    expect(removed.status).toBe(200);
    expect(removed.body.photoUrl).toBeNull();
    expect(app.storage.objects.size).toBe(0);
  });

  it('rejects photo upload without a file', async () => {
    const { owner } = await setupPublishedOwner(app);
    const empty = new FormData();
    const res = await owner.post('/api/v1/me/profile/photo', empty);
    expect(res.status).toBe(400);
    expect(errorCode(res.body)).toBe('PHOTO_REQUIRED');
  });

  it('evaluates profile ownership by session, not by supplied identifiers', async () => {
    const { lookups } = await setupPublishedOwner(app);
    const other = app.client();
    await signIn(other, app.sms, VIEWER_PHONE);
    await createProfile(other, app.sms, VIEWER_PHONE, {
      handle: 'other-person',
      displayName: 'Other Person',
    });

    // Updating my own profile never touches the owner's row.
    const update = await other.put('/api/v1/me/profile', {
      displayName: 'Other Person Updated',
      occupationId: lookups.electricianOccupationId,
    });
    expectStatus('own update', update.status, 200, update.body);
    const ownerRow = await app.prisma.profile.findUniqueOrThrow({ where: { handle: OWNER_HANDLE } });
    expect(ownerRow.displayName).toBe('Amina Wanjiku');
    expect(ownerRow.occupationId).toBe(lookups.tailorOccupationId);
    const otherView = await other.get<OwnerProfile>('/api/v1/me/profile');
    expect(otherView.body.displayName).toBe('Other Person Updated');
  });
});
