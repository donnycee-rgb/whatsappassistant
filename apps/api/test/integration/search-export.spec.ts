import sharp from 'sharp';
import {
  createTestApp,
  errorCode,
  loadLookupIds,
  resetDb,
  signIn,
  type TestApp,
} from '../helpers/harness';
import {
  OWNER_HANDLE,
  OWNER_PHONE,
  SECRET_WORDS,
  VIEWER_PHONE,
  expectStatus,
  setupPublishedOwner,
} from '../helpers/fixtures';
import type { ExportPayload } from '@george/shared';
import { encodeCursor } from '../../src/common/cursor';
import { loadConfig } from '../../src/config/env';
import { AccountDeletionService } from '../../src/modules/account/account-deletion.service';

let app: TestApp;
let config: ReturnType<typeof loadConfig>;

const EXTRA_HANDLES = ['john-tailor', 'zawadi-tailor'];

beforeAll(async () => {
  app = await createTestApp({
    SEARCH_PAGE_SIZE: '2',
    SEARCH_MAX_PAGE_DEPTH: '2',
  });
  config = loadConfig();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDb(app.prisma);
  app.sms.clear();
  app.queue.jobs.length = 0;
});

interface SearchCard {
  handle: string;
  type: string;
  verifiedPhone: boolean;
  verifiedBusiness: boolean;
  displayName?: string;
  headline?: string;
  occupationName?: string;
  services?: string[];
  organisationNames?: string[];
  countyName?: string;
  photoUrl?: string | null;
}

interface ExportProfileShape {
  handle: string;
  headline: string | null;
  about: string | null;
  organisations: { name: string; linkedHandle: string | null }[];
  visibilities: Record<string, string>;
  contacts: { type: string; value: string; visibility: string }[];
}

interface SearchBody {
  items: SearchCard[];
  nextCursor: string | null;
}

async function addPublishedTailor(phone: string, handle: string, displayName: string): Promise<void> {
  const client = app.client();
  await signIn(client, app.sms, phone);
  const lookups = await loadLookupIds(app.client());
  const created = await client.post('/api/v1/profiles', { type: 'PERSON', handle, displayName });
  expectStatus('create extra profile', created.status, 201, created.body);
  const updated = await client.put('/api/v1/me/profile', {
    occupationId: lookups.tailorOccupationId,
    countyId: lookups.nairobiCountyId,
    about: 'Custom tailoring and alterations in Nairobi.',
    status: 'PUBLISHED',
  });
  expectStatus('publish extra profile', updated.status, 200, updated.body);
}

describe('public search', () => {
  it('finds published profiles by PUBLIC fields only and omits restricted fields from result cards', async () => {
    await setupPublishedOwner(app);
    await addPublishedTailor('+254712300201', EXTRA_HANDLES[0] ?? 'john-tailor', 'John Kamau');

    const matches = await app.client().get<SearchBody>('/api/v1/search?q=amina');
    expect(matches.status).toBe(200);
    const ownerCard = matches.body.items.find((item) => item.handle === OWNER_HANDLE);
    expect(ownerCard).toBeDefined();
    expect(ownerCard?.displayName).toBe('Amina Wanjiku');
    expect(ownerCard?.occupationName?.toLowerCase()).toBe('tailor');
    expect(ownerCard?.countyName).toContain('Nairobi');
    expect(ownerCard?.verifiedPhone).toBe(true);
    expect(ownerCard?.verifiedBusiness).toBe(false);
    expect(ownerCard?.headline).toBeUndefined();
    expect(ownerCard?.services).toBeUndefined();
    expect(ownerCard?.organisationNames).toBeUndefined();
    for (const secret of [
      SECRET_WORDS.headline,
      SECRET_WORDS.about,
      SECRET_WORDS.service,
      SECRET_WORDS.organisation,
      SECRET_WORDS.approvedEmail,
      SECRET_WORDS.hiddenWhatsapp,
    ]) {
      expect(matches.text).not.toContain(secret);
    }

    // PUBLIC fields still match: occupation, county and display name.
    for (const query of ['tailor', 'nairobi', 'wanjiku']) {
      const res = await app.client().get<SearchBody>(`/api/v1/search?q=${encodeURIComponent(query)}`);
      expect(res.status).toBe(200);
      expect(res.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(true);
    }

    // APPROVED and HIDDEN content never influences search matching.
    for (const secret of [
      SECRET_WORDS.headline,
      SECRET_WORDS.service,
      SECRET_WORDS.organisation,
      SECRET_WORDS.about,
      SECRET_WORDS.approvedEmail,
    ]) {
      const res = await app.client().get<SearchBody>(`/api/v1/search?q=${encodeURIComponent(secret)}`);
      expect(res.status).toBe(200);
      expect(res.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);
    }
  });

  it('keeps approved-only fields out of search even after the viewer is granted access', async () => {
    await setupPublishedOwner(app);
    const viewer = app.client();
    await signIn(viewer, app.sms, VIEWER_PHONE);
    const requested = await viewer.post<{ id: string }>(`/api/v1/profiles/${OWNER_HANDLE}/access-requests`, {});
    expect(requested.status).toBe(201);
    const owner = app.client();
    await signIn(owner, app.sms, OWNER_PHONE);
    const decision = await owner.post(`/api/v1/access-requests/${requested.body.id}/approve`);
    expect(decision.status).toBe(200);

    const byApprovedWord = await viewer.get<SearchBody>(
      `/api/v1/search?q=${encodeURIComponent(SECRET_WORDS.service)}`,
    );
    expect(byApprovedWord.status).toBe(200);
    expect(byApprovedWord.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);

    const byPublicWord = await viewer.get<SearchBody>('/api/v1/search?q=amina');
    expect(byPublicWord.status).toBe(200);
    const card = byPublicWord.body.items.find((item) => item.handle === OWNER_HANDLE);
    expect(card).toBeDefined();
    expect(card?.headline).toBeUndefined();
    expect(card?.services).toBeUndefined();
    expect(card?.organisationNames).toBeUndefined();
    expect(JSON.stringify(card)).not.toContain(SECRET_WORDS.headline);
    expect(JSON.stringify(card)).not.toContain(SECRET_WORDS.service);
  });

  it('paginates with tamper-evident cursors and enforces the maximum page depth', async () => {
    await setupPublishedOwner(app);
    await addPublishedTailor('+254712300202', EXTRA_HANDLES[0] ?? 'john-tailor', 'John Kamau');
    await addPublishedTailor('+254712300203', EXTRA_HANDLES[1] ?? 'zawadi-tailor', 'Zawadi Auma');

    const seen: string[] = [];
    const first = await app.client().get<SearchBody>('/api/v1/search?q=tailor');
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    seen.push(...first.body.items.map((item) => item.handle));

    let cursor: string | null = first.body.nextCursor;
    let pages = 1;
    while (cursor) {
      const page = await app.client().get<SearchBody>(
        `/api/v1/search?q=tailor&cursor=${encodeURIComponent(cursor)}`,
      );
      expect(page.status).toBe(200);
      seen.push(...page.body.items.map((item) => item.handle));
      cursor = page.body.nextCursor;
      pages += 1;
      if (pages > 5) throw new Error('pagination loop did not terminate');
    }
    expect(pages).toBe(2);
    expect(new Set(seen)).toEqual(new Set([OWNER_HANDLE, EXTRA_HANDLES[0], EXTRA_HANDLES[1]]));
    expect(seen).toHaveLength(3);

    const tampered = await app.client().get(
      `/api/v1/search?q=tailor&cursor=${encodeURIComponent(`${first.body.nextCursor}tamper`)}`,
    );
    expect(tampered.status).toBe(400);
    expect(errorCode(tampered.body)).toBe('INVALID_CURSOR');

    const garbage = await app.client().get('/api/v1/search?q=tailor&cursor=not-a-cursor');
    expect(garbage.status).toBe(400);
    expect(errorCode(garbage.body)).toBe('INVALID_CURSOR');

    // A correctly signed cursor that claims to be past the allowed depth is rejected.
    const profileId = (await app.prisma.profile.findUniqueOrThrow({ where: { handle: OWNER_HANDLE } })).id;
    const tooDeep = encodeCursor(
      { s: 0.5, i: profileId, d: config.scraping.searchMaxPageDepth + 1 },
      config.otp.hmacSecret,
    );
    const deepRes = await app.client().get(
      `/api/v1/search?q=tailor&cursor=${encodeURIComponent(tooDeep)}`,
    );
    expect(deepRes.status).toBe(400);
    expect(errorCode(deepRes.body)).toBe('DEPTH_LIMIT_REACHED');
  });

  it('does not let county or occupation filters reveal fields the owner has not made PUBLIC', async () => {
    const { lookups } = await setupPublishedOwner(app, {
      visibilities: {
        displayName: 'PUBLIC',
        headline: 'APPROVED',
        occupation: 'HIDDEN',
        organisationType: 'PUBLIC',
        organisations: 'HIDDEN',
        services: 'APPROVED',
        about: 'APPROVED',
        location: 'HIDDEN',
        photo: 'PUBLIC',
      },
    });

    // The profile is still findable by its public display name...
    const byName = await app.client().get<SearchBody>('/api/v1/search?q=amina');
    expect(byName.status).toBe(200);
    expect(byName.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(true);

    // ...but a filter on a hidden field must behave as if the profile does not match.
    const byHiddenCounty = await app.client().get<SearchBody>(
      `/api/v1/search?q=amina&countyId=${lookups.nairobiCountyId}`,
    );
    expect(byHiddenCounty.status).toBe(200);
    expect(byHiddenCounty.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);

    const byHiddenOccupation = await app.client().get<SearchBody>(
      `/api/v1/search?q=amina&occupationId=${lookups.tailorOccupationId}`,
    );
    expect(byHiddenOccupation.status).toBe(200);
    expect(byHiddenOccupation.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);
  });

  it('validates query input strictly and supports county and occupation filters', async () => {
    const { lookups } = await setupPublishedOwner(app);

    const tooShort = await app.client().get('/api/v1/search?q=a');
    expect(tooShort.status).toBe(400);
    expect(errorCode(tooShort.body)).toBe('VALIDATION_ERROR');

    const unknownParam = await app.client().get('/api/v1/search?q=amina&sort=popular');
    expect(unknownParam.status).toBe(400);
    expect(errorCode(unknownParam.body)).toBe('VALIDATION_ERROR');

    const badFilter = await app.client().get('/api/v1/search?q=amina&countyId=nope');
    expect(badFilter.status).toBe(400);
    expect(errorCode(badFilter.body)).toBe('VALIDATION_ERROR');

    const matching = await app.client().get<SearchBody>(
      `/api/v1/search?q=amina&countyId=${lookups.nairobiCountyId}&occupationId=${lookups.tailorOccupationId}`,
    );
    expect(matching.status).toBe(200);
    expect(matching.body.items.map((item) => item.handle)).toContain(OWNER_HANDLE);

    const otherCounty = await app.client().get<SearchBody>(
      `/api/v1/search?q=amina&countyId=${lookups.kisumuCountyId}`,
    );
    expect(otherCounty.status).toBe(200);
    expect(otherCounty.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);

    const otherOccupation = await app.client().get<SearchBody>(
      `/api/v1/search?q=amina&occupationId=${lookups.electricianOccupationId}`,
    );
    expect(otherOccupation.status).toBe(200);
    expect(otherOccupation.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);
  });

  it('excludes draft profiles and the profiles of blocked viewers, for signed-in searches', async () => {
    const { owner } = await setupPublishedOwner(app);
    const lookups = await loadLookupIds(app.client());
    const draftClient = app.client();
    await signIn(draftClient, app.sms, '+254712300204');
    await draftClient.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'draft-tailor',
      displayName: 'Draft Tailor',
    });
    await draftClient.put('/api/v1/me/profile', {
      occupationId: lookups.tailorOccupationId,
      countyId: lookups.nairobiCountyId,
    });

    const viewer = app.client();
    await signIn(viewer, app.sms, VIEWER_PHONE);
    const before = await viewer.get<SearchBody>('/api/v1/search?q=tailor');
    expect(before.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(true);
    expect(before.body.items.some((item) => item.handle === 'draft-tailor')).toBe(false);

    const block = await owner.post('/api/v1/me/blocks', { handle: 'amina-tailor' });
    expect(block.status).toBe(400);
    const blockViewer = await owner.post('/api/v1/me/blocks', {
      userId: (await app.prisma.user.findUniqueOrThrow({ where: { phone: VIEWER_PHONE } })).id,
    });
    expect(blockViewer.status).toBe(201);

    const viewerAfter = await viewer.get<SearchBody>('/api/v1/search?q=tailor');
    expect(viewerAfter.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);
    const anonAfter = await app.client().get<SearchBody>('/api/v1/search?q=tailor');
    expect(anonAfter.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(true);
  });
});

describe('account export', () => {
  it('exports the owner\'s full data including hidden fields and contacts, decrypted', async () => {
    const { owner } = await setupPublishedOwner(app);
    const viewer = app.client();
    await signIn(viewer, app.sms, VIEWER_PHONE);

    const anon = await app.client().get('/api/v1/me/export');
    expect(anon.status).toBe(401);
    expect(errorCode(anon.body)).toBe('AUTH_REQUIRED');

    const res = await owner.get<ExportPayload>('/api/v1/me/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="george-export.json"');
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = res.body;
    expect(body.account.phone).toBe(OWNER_PHONE);
    expect(body.account.consents).toHaveLength(1);
    expect(body.account.consents[0]?.policyVersion).toBe(config.policyVersion);
    const profile = body.profile as ExportProfileShape | null;
    expect(profile?.handle).toBe(OWNER_HANDLE);
    expect(profile?.headline).toContain(SECRET_WORDS.headline);
    expect(profile?.about).toContain(SECRET_WORDS.about);
    expect(profile?.organisations).toEqual([
      { name: `${SECRET_WORDS.organisation} Collective`, linkedHandle: null },
    ]);
    expect(profile?.visibilities.headline).toBe('APPROVED');
    expect(profile?.visibilities.organisations).toBe('HIDDEN');
    expect(profile?.contacts.map((contact) => contact.value)).toEqual([
      '+254712345678',
      SECRET_WORDS.approvedEmail,
      SECRET_WORDS.hiddenWhatsapp,
    ]);
    expect(profile?.contacts.map((contact) => contact.visibility)).toEqual([
      'PUBLIC',
      'APPROVED',
      'HIDDEN',
    ]);
    expect(body.sessions.length).toBeGreaterThanOrEqual(1);
    expect(body.sessions.every((session) => !('tokenHash' in session))).toBe(true);
    expect(body.auditLog.map((entry) => entry.action)).toContain('AUTH_SIGNUP');

    // Exporting is audited (the DATA_EXPORTED row is written during the request and shows on the next export too).
    const audit = await app.prisma.auditLog.findMany({
      where: { actorId: body.account.id, action: 'DATA_EXPORTED' },
    });
    expect(audit.length).toBeGreaterThanOrEqual(1);

    // Another user's export never contains the owner's data.
    const otherExport = await viewer.get<ExportPayload>('/api/v1/me/export');
    expect(otherExport.status).toBe(200);
    expect(otherExport.body.profile).toBeNull();
    for (const secret of [
      SECRET_WORDS.headline,
      SECRET_WORDS.about,
      SECRET_WORDS.service,
      SECRET_WORDS.organisation,
      SECRET_WORDS.approvedEmail,
      SECRET_WORDS.hiddenWhatsapp,
      OWNER_HANDLE,
    ]) {
      expect(otherExport.text).not.toContain(secret);
    }
  });
});

describe('account deletion (two-phase with grace period)', () => {
  it('requests deletion: validates confirmation, revokes sessions, hides the profile and queues a delayed purge', async () => {
    const { owner, userId } = await setupPublishedOwner(app);

    const wrong = await owner.post('/api/v1/me/deletion', { confirm: 'KEEP' });
    expect(wrong.status).toBe(400);
    expect(errorCode(wrong.body)).toBe('VALIDATION_ERROR');

    const oldCookie = owner.cookie('sid') ?? '';
    const res = await owner.post<{ deletionScheduledAt: string; gracePeriodDays: number }>(
      '/api/v1/me/deletion',
      { confirm: 'DELETE' },
    );
    expect(res.status).toBe(202);
    expect(res.body.gracePeriodDays).toBe(config.deletion.gracePeriodDays);
    const scheduled = new Date(res.body.deletionScheduledAt).getTime();
    expect(scheduled).toBeGreaterThan(Date.now() + (config.deletion.gracePeriodDays * 24 - 1) * 3600 * 1000);
    expect(owner.cookie('sid')).toBeUndefined();

    // Session is revoked server-side.
    const replay = await fetch(`${app.baseUrl}/api/v1/auth/me`, {
      headers: { Cookie: `sid=${oldCookie}` },
    });
    expect(replay.status).toBe(401);

    // Public reads and search no longer show the profile.
    expect((await app.client().get(`/api/v1/profiles/${OWNER_HANDLE}`)).status).toBe(404);
    const search = await app.client().get<SearchBody>('/api/v1/search?q=amina');
    expect(search.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);

    // The purge job is queued with the full grace-period delay.
    const job = app.queue.jobs.find((item) => item.name === 'account-deletion');
    expect(job).toBeDefined();
    expect(job?.jobName).toBe('purge-account');
    expect(job?.data).toMatchObject({ userId, scheduledAt: res.body.deletionScheduledAt });
    const options = job?.options as { delay?: number } | undefined;
    expect(options?.delay ?? 0).toBeGreaterThanOrEqual(Math.max(0, scheduled - Date.now() - 5000));

    const status = await owner.get<unknown>('/api/v1/me/deletion');
    expect(status.status).toBe(401);

    // A due-check before the deadline must not delete the account.
    const row = await app.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const deletion = app.app.get(AccountDeletionService);
    const early = await deletion.processDue(userId, row.deletionScheduledAt ?? new Date());
    expect(early).toBe(false);
    expect(await app.prisma.user.findUnique({ where: { id: userId } })).not.toBeNull();
  });

  it('lets the owner cancel deletion by signing in again with OTP during the grace period', async () => {
    const { owner, userId } = await setupPublishedOwner(app);
    const requested = await owner.post('/api/v1/me/deletion', { confirm: 'DELETE' });
    expect(requested.status).toBe(202);

    const returning = app.client();
    await returning.post('/api/v1/auth/request-otp', { phone: OWNER_PHONE });
    const code = app.sms.last(OWNER_PHONE) ?? '';
    const verify = await returning.post<{ restoredFromDeletion: boolean }>('/api/v1/auth/verify-otp', {
      phone: OWNER_PHONE,
      code,
    });
    expect(verify.status).toBe(200);
    expect(verify.body.restoredFromDeletion).toBe(true);

    const me = await returning.get<{ user: { id: string }; deletionScheduledAt: string | null }>(
      '/api/v1/auth/me',
    );
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(userId);
    expect(me.body.deletionScheduledAt).toBeNull();

    const profile = await app.client().get(`/api/v1/profiles/${OWNER_HANDLE}`);
    expect(profile.status).toBe(200);

    const cancelAgain = await returning.delete<{ deletionScheduledAt: null }>('/api/v1/me/deletion');
    expect(cancelAgain.status).toBe(200);
    expect(cancelAgain.body).toEqual({ deletionScheduledAt: null });

    const actions = (await app.prisma.auditLog.findMany({ where: { actorId: userId } })).map(
      (entry) => entry.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining(['ACCOUNT_DELETION_REQUESTED', 'ACCOUNT_DELETION_CANCELLED']),
    );
  });

  it('hard-deletes on the phase-two worker: removes storage objects and rows, keeps the audit trail', async () => {
    const { owner, userId, profileId } = await setupPublishedOwner(app);
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 31, g: 77, b: 58 } },
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'me.png');
    const upload = await owner.post('/api/v1/me/profile/photo', form);
    expect(upload.status).toBe(200);
    expect(app.storage.objects.size).toBe(1);

    const requested = await owner.post<{ deletionScheduledAt: string }>('/api/v1/me/deletion', {
      confirm: 'DELETE',
    });
    expect(requested.status).toBe(202);
    const scheduledAt = new Date(requested.body.deletionScheduledAt);
    const deletion = app.app.get(AccountDeletionService);

    // Mismatched schedule or not-yet-due schedule never purges.
    expect(await deletion.processDue(userId, new Date(scheduledAt.getTime() + 1000))).toBe(false);
    expect(await deletion.processDue(userId, scheduledAt)).toBe(false);
    expect(await app.prisma.user.findUnique({ where: { id: userId } })).not.toBeNull();

    // Simulate the deadline arriving.
    const dueAt = new Date(Date.now() - 1000);
    await app.prisma.user.update({
      where: { id: userId },
      data: { deletedAt: dueAt, deletionScheduledAt: dueAt },
    });
    expect(await deletion.processDue(userId, dueAt)).toBe(true);

    expect(await app.prisma.user.findUnique({ where: { id: userId } })).toBeNull();
    expect(await app.prisma.profile.findUnique({ where: { id: profileId } })).toBeNull();
    expect(await app.prisma.session.count({ where: { userId } })).toBe(0);
    expect(await app.prisma.consentRecord.count({ where: { userId } })).toBe(0);
    expect(app.storage.objects.size).toBe(0);

    const hardDelete = await app.prisma.auditLog.findFirst({
      where: { action: 'ACCOUNT_HARD_DELETED', subjectId: userId },
    });
    expect(hardDelete).not.toBeNull();
    expect(hardDelete?.actorId).toBeNull();
    expect(hardDelete?.actorRole).toBe('SYSTEM');

    // A later sign-in starts a fresh account rather than restoring deleted data.
    const newcomer = app.client();
    const { userId: newUserId } = await signIn(newcomer, app.sms, OWNER_PHONE);
    expect(newUserId).not.toBe(userId);
    expect((await newcomer.get<{ profile: null }>('/api/v1/auth/me')).body.profile).toBeNull();
    expect((await app.client().get(`/api/v1/profiles/${OWNER_HANDLE}`)).status).toBe(404);
  });
});
