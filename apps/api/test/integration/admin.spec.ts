import {
  createTestApp,
  errorCode,
  loadLookupIds,
  resetDb,
  signIn,
  type ApiClient,
  type TestApp,
} from '../helpers/harness';
import { OWNER_HANDLE, OWNER_PHONE, expectStatus, setupPublishedOwner } from '../helpers/fixtures';
import type { OwnerProfile, Paginated, ReportItem } from '@george/shared';

let app: TestApp;

const REPORTER_PHONE = '+254714400001';
const STAFF_PHONE = '+254714400002';
const ADMIN_PHONE = '+254714400003';
const REPORTER_HANDLE = 'carol-reporter';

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

async function createReport(
  reporter: ApiClient,
  handle: string,
  reporterPhone = REPORTER_PHONE,
  reporterHandle = REPORTER_HANDLE,
): Promise<{ owner: ApiClient; profileId: string; reportId: string }> {
  const { owner, profileId } = await setupPublishedOwner(app);
  const lookups = await loadLookupIds(app.client());
  const { userId } = await signIn(reporter, app.sms, reporterPhone);
  await reporter.post('/api/v1/profiles', {
    type: 'PERSON',
    handle: reporterHandle,
    displayName: 'Carol Reporter',
  });
  const report = await reporter.post<{ id: string; status: string }>(`/api/v1/profiles/${handle}/reports`, {
    reasonId: lookups.reportReasonId,
    details: 'The listed services are misleading.',
  });
  expectStatus('create report', report.status, 201, report.body);
  expect(report.body.status).toBe('OPEN');
  expect(userId).toBeTruthy();
  return { owner, profileId, reportId: report.body.id };
}

async function promote(client: ApiClient, phone: string, role: 'STAFF' | 'ADMIN'): Promise<string> {
  await signIn(client, app.sms, phone);
  const user = await app.prisma.user.findUniqueOrThrow({ where: { phone } });
  await app.prisma.user.update({ where: { id: user.id }, data: { role } });
  return user.id;
}

describe('abuse reports (user side)', () => {
  it('lets a signed-in user report a published profile once, and rejects self-reports, bad lookups and anon', async () => {
    const { owner } = await setupPublishedOwner(app);
    const lookups = await loadLookupIds(app.client());

    const anon = app.client();
    const unauth = await anon.post(`/api/v1/profiles/${OWNER_HANDLE}/reports`, {
      reasonId: lookups.reportReasonId,
    });
    expect(unauth.status).toBe(401);
    expect(errorCode(unauth.body)).toBe('AUTH_REQUIRED');

    const self = await owner.post(`/api/v1/profiles/${OWNER_HANDLE}/reports`, {
      reasonId: lookups.reportReasonId,
    });
    expect(self.status).toBe(400);
    expect(errorCode(self.body)).toBe('CANNOT_REPORT_SELF');

    const reporter = app.client();
    await signIn(reporter, app.sms, REPORTER_PHONE);

    const badReason = await reporter.post(`/api/v1/profiles/${OWNER_HANDLE}/reports`, {
      reasonId: '00000000-0000-4000-8000-000000000000',
    });
    expect(badReason.status).toBe(400);
    expect(errorCode(badReason.body)).toBe('VALIDATION_ERROR');

    const unknownField = await reporter.post(`/api/v1/profiles/${OWNER_HANDLE}/reports`, {
      reasonId: lookups.reportReasonId,
      priority: 'urgent',
    });
    expect(unknownField.status).toBe(400);
    expect(errorCode(unknownField.body)).toBe('VALIDATION_ERROR');

    const missing = await reporter.post('/api/v1/profiles/no-such-handle/reports', {
      reasonId: lookups.reportReasonId,
    });
    expect(missing.status).toBe(404);

    const created = await reporter.post<{ id: string; status: string }>(
      `/api/v1/profiles/${OWNER_HANDLE}/reports`,
      { reasonId: lookups.reportReasonId, details: 'Fake certifications shown.' },
    );
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('OPEN');

    const duplicate = await reporter.post(`/api/v1/profiles/${OWNER_HANDLE}/reports`, {
      reasonId: lookups.reportReasonId,
    });
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate.body)).toBe('REPORT_EXISTS');

    const stored = await app.prisma.report.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(stored.status).toBe('OPEN');
    expect(stored.details).toBe('Fake certifications shown.');
  });
});

describe('role gates on admin endpoints', () => {
  it('denies anonymous (401), ordinary users (403) and staff on admin-only routes', async () => {
    const { profileId, reportId } = await createReport(app.client(), OWNER_HANDLE);

    // Anonymous.
    const anon = app.client();
    expect((await anon.get('/api/v1/admin/reports')).status).toBe(401);
    expect((await anon.get('/api/v1/admin/audit')).status).toBe(401);
    expect((await anon.post(`/api/v1/admin/reports/${reportId}/resolve`, { outcome: 'RESOLVED' })).status).toBe(401);
    expect((await anon.post(`/api/v1/admin/profiles/${profileId}/suspend`, { reason: 'abuse' })).status).toBe(401);

    // Ordinary signed-in user.
    const user = app.client();
    await signIn(user, app.sms, REPORTER_PHONE);
    const userGets = [
      await user.get('/api/v1/admin/reports'),
      await user.get('/api/v1/admin/audit'),
      await user.post(`/api/v1/admin/reports/${reportId}/resolve`, { outcome: 'RESOLVED' }),
      await user.post(`/api/v1/admin/profiles/${profileId}/suspend`, { reason: 'abuse' }),
      await user.post(`/api/v1/admin/profiles/${profileId}/restore`),
      await user.post(`/api/v1/admin/profiles/${profileId}/verify-business`, { verified: true }),
    ];
    for (const res of userGets) {
      expect(res.status).toBe(403);
      expect(errorCode(res.body)).toBe('FORBIDDEN');
    }

    // Staff: allowed on reports + audit, forbidden on profile administration.
    const staff = app.client();
    await promote(staff, STAFF_PHONE, 'STAFF');
    expect((await staff.get('/api/v1/admin/reports')).status).toBe(200);
    expect((await staff.get('/api/v1/admin/audit')).status).toBe(200);
    const staffAdminWrites = [
      await staff.post(`/api/v1/admin/profiles/${profileId}/suspend`, { reason: 'abuse' }),
      await staff.post(`/api/v1/admin/profiles/${profileId}/restore`),
      await staff.post(`/api/v1/admin/profiles/${profileId}/verify-business`, { verified: true }),
    ];
    for (const res of staffAdminWrites) {
      expect(res.status).toBe(403);
      expect(errorCode(res.body)).toBe('FORBIDDEN');
    }
    const stillPublished = await app.prisma.profile.findUniqueOrThrow({ where: { id: profileId } });
    expect(stillPublished.status).toBe('PUBLISHED');
  });
});

describe('trust & safety workflow', () => {
  it('lists, filters and paginates the report queue, resolves and dismisses reports with audit entries', async () => {
    const { profileId, reportId } = await createReport(app.client(), OWNER_HANDLE);
    const lookups = await loadLookupIds(app.client());
    const secondReporter = app.client();
    await signIn(secondReporter, app.sms, '+254714400004');
    await secondReporter.post('/api/v1/profiles', {
      type: 'PERSON',
      handle: 'dan-reporter',
      displayName: 'Dan Reporter',
    });
    const secondReport = await secondReporter.post<{ id: string }>(`/api/v1/profiles/${OWNER_HANDLE}/reports`, {
      reasonId: lookups.reportReasonId,
      details: 'Another complaint about the same profile.',
    });
    expect(secondReport.status).toBe(201);
    const second = { reportId: secondReport.body.id };

    const staff = app.client();
    const staffId = await promote(staff, STAFF_PHONE, 'STAFF');

    const openOnly = await staff.get<Paginated<ReportItem>>('/api/v1/admin/reports?status=OPEN');
    expect(openOnly.status).toBe(200);
    const ids = openOnly.body.items.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining([reportId, second.reportId]));
    const listed = openOnly.body.items.find((item) => item.id === reportId);
    expect(listed?.status).toBe('OPEN');
    expect(listed?.reason).toBeTruthy();
    expect(listed?.details).toBe('The listed services are misleading.');
    expect(listed?.profile.id).toBe(profileId);
    expect(listed?.profile.handle).toBe(OWNER_HANDLE);
    expect(listed?.reporter.userId).toBeTruthy();
    expect(listed?.reporter.label).toBe('Carol Reporter');

    // Phone numbers never appear in report payloads.
    expect(openOnly.text).not.toContain(REPORTER_PHONE);
    expect(openOnly.text).not.toContain('254714400001');
    expect(openOnly.text).not.toContain(OWNER_PHONE);

    const invalidFilter = await staff.get('/api/v1/admin/reports?status=CLOSED');
    expect(invalidFilter.status).toBe(400);
    expect(errorCode(invalidFilter.body)).toBe('VALIDATION_ERROR');

    const badCursor = await staff.get('/api/v1/admin/reports?cursor=garbage');
    expect(badCursor.status).toBe(400);
    expect(errorCode(badCursor.body)).toBe('INVALID_CURSOR');

    const page1 = await staff.get<Paginated<ReportItem>>('/api/v1/admin/reports?status=OPEN&limit=1');
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.nextCursor).toBeTruthy();
    const page2 = await staff.get<Paginated<ReportItem>>(
      `/api/v1/admin/reports?status=OPEN&limit=1&cursor=${encodeURIComponent(page1.body.nextCursor ?? '')}`,
    );
    expect(page2.status).toBe(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0]?.id).not.toBe(page1.body.items[0]?.id);

    const notFound = await staff.post('/api/v1/admin/reports/00000000-0000-4000-8000-000000000000/resolve', {
      outcome: 'RESOLVED',
    });
    expect(notFound.status).toBe(404);
    expect(errorCode(notFound.body)).toBe('REPORT_NOT_FOUND');

    const badOutcome = await staff.post(`/api/v1/admin/reports/${reportId}/resolve`, {
      outcome: 'IGNORED',
    });
    expect(badOutcome.status).toBe(400);
    expect(errorCode(badOutcome.body)).toBe('VALIDATION_ERROR');

    const resolved = await staff.post<ReportItem>(`/api/v1/admin/reports/${reportId}/resolve`, {
      outcome: 'RESOLVED',
      note: 'Owner contacted and details corrected.',
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe('RESOLVED');
    expect(resolved.body.resolutionNote).toBe('Owner contacted and details corrected.');
    expect(resolved.body.resolvedAt).toBeTruthy();

    const again = await staff.post(`/api/v1/admin/reports/${reportId}/resolve`, { outcome: 'DISMISSED' });
    expect(again.status).toBe(409);
    expect(errorCode(again.body)).toBe('REPORT_NOT_OPEN');

    const dismissed = await staff.post<ReportItem>(`/api/v1/admin/reports/${second.reportId}/resolve`, {
      outcome: 'DISMISSED',
      note: 'No policy breach found.',
    });
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.status).toBe('DISMISSED');

    const openAfter = await staff.get<Paginated<ReportItem>>('/api/v1/admin/reports?status=OPEN');
    expect(openAfter.body.items.some((item) => item.id === reportId || item.id === second.reportId)).toBe(false);

    const audit = await staff.get<Paginated<{ action: string; actorId: string | null }>>(
      '/api/v1/admin/audit?action=REPORT_RESOLVED&limit=5',
    );
    expect(audit.status).toBe(200);
    expect(audit.body.items.some((item) => item.action === 'REPORT_RESOLVED' && item.actorId === staffId)).toBe(true);
    const dismissedAudit = await staff.get<Paginated<{ action: string }>>(
      '/api/v1/admin/audit?action=REPORT_DISMISSED&limit=5',
    );
    expect(dismissedAudit.body.items.some((item) => item.action === 'REPORT_DISMISSED')).toBe(true);

    const badAction = await staff.get('/api/v1/admin/audit?action=NOT_AN_ACTION');
    expect(badAction.status).toBe(400);
    expect(errorCode(badAction.body)).toBe('VALIDATION_ERROR');
    const badAuditCursor = await staff.get('/api/v1/admin/audit?cursor=abc');
    expect(badAuditCursor.status).toBe(400);
    expect(errorCode(badAuditCursor.body)).toBe('INVALID_CURSOR');
  });

  it('suspends a published profile as admin: it vanishes from reads and search, owner is locked out, restore brings it back', async () => {
    const { owner, profileId } = await setupPublishedOwner(app);

    const admin = app.client();
    const adminId = await promote(admin, ADMIN_PHONE, 'ADMIN');

    const shortReason = await admin.post(`/api/v1/admin/profiles/${profileId}/suspend`, { reason: 'x' });
    expect(shortReason.status).toBe(400);
    expect(errorCode(shortReason.body)).toBe('VALIDATION_ERROR');

    const missing = await admin.post('/api/v1/admin/profiles/00000000-0000-4000-8000-000000000000/suspend', {
      reason: 'Repeated harassment reports',
    });
    expect(missing.status).toBe(404);
    expect(errorCode(missing.body)).toBe('PROFILE_NOT_FOUND');

    const suspended = await admin.post<{ id: string; status: string }>(
      `/api/v1/admin/profiles/${profileId}/suspend`,
      { reason: 'Repeated harassment reports' },
    );
    expect(suspended.status).toBe(200);
    expect(suspended.body).toEqual({ id: profileId, status: 'SUSPENDED' });

    const suspendAgain = await admin.post(`/api/v1/admin/profiles/${profileId}/suspend`, {
      reason: 'Repeated harassment reports',
    });
    expect(suspendAgain.status).toBe(409);
    expect(errorCode(suspendAgain.body)).toBe('PROFILE_NOT_PUBLISHED');

    // Public reads and anonymous search no longer expose the profile.
    expect((await app.client().get(`/api/v1/profiles/${OWNER_HANDLE}`)).status).toBe(404);
    const search = await app.client().get<{ items: { handle: string }[] }>('/api/v1/search?q=amina');
    expect(search.body.items.some((item) => item.handle === OWNER_HANDLE)).toBe(false);

    // The owner still sees their own data but cannot republish themselves.
    const own = await owner.get<OwnerProfile>('/api/v1/me/profile');
    expect(own.status).toBe(200);
    expect(own.body.status).toBe('SUSPENDED');
    expect(own.body.suspendedReason).toBe('Repeated harassment reports');
    const selfPublish = await owner.put('/api/v1/me/profile', { status: 'PUBLISHED' });
    expect(selfPublish.status).toBe(403);
    expect(errorCode(selfPublish.body)).toBe('PROFILE_SUSPENDED');
    const selfDraft = await owner.put('/api/v1/me/profile', { status: 'DRAFT' });
    expect(selfDraft.status).toBe(403);
    expect(errorCode(selfDraft.body)).toBe('PROFILE_SUSPENDED');

    // Restore returns it to published and clears the suspension fields.
    const restore = await admin.post<{ id: string; status: string }>(
      `/api/v1/admin/profiles/${profileId}/restore`,
    );
    expect(restore.status).toBe(200);
    expect(restore.body).toEqual({ id: profileId, status: 'PUBLISHED' });
    const restoreAgain = await admin.post(`/api/v1/admin/profiles/${profileId}/restore`);
    expect(restoreAgain.status).toBe(409);
    expect(errorCode(restoreAgain.body)).toBe('PROFILE_NOT_SUSPENDED');

    expect((await app.client().get(`/api/v1/profiles/${OWNER_HANDLE}`)).status).toBe(200);

    const audit = await admin.get<Paginated<{ action: string; actorId: string | null; metadata: unknown }>>(
      '/api/v1/admin/audit?action=ADMIN_PROFILE_SUSPENDED&limit=5',
    );
    expect(audit.body.items.some((item) => item.actorId === adminId)).toBe(true);
    const restoredAudit = await admin.get<Paginated<{ action: string; actorId: string | null }>>(
      '/api/v1/admin/audit?action=ADMIN_PROFILE_RESTORED&limit=5',
    );
    expect(restoredAudit.body.items.some((item) => item.actorId === adminId)).toBe(true);
  });

  it('verifies only business profiles and reflects verification on public reads (verifiedBusiness flag)', async () => {
    const business = app.client();
    await signIn(business, app.sms, '+254714400010');
    const lookups = await loadLookupIds(app.client());
    const created = await business.post<{ id: string }>('/api/v1/profiles', {
      type: 'BUSINESS',
      handle: 'verified-tailors',
      displayName: 'Verified Tailors',
    });
    expect(created.status).toBe(201);
    const published = await business.put('/api/v1/me/profile', {
      organisationTypeId: lookups.orgTypeId,
      occupationId: lookups.tailorOccupationId,
      services: ['Tailoring'],
      countyId: lookups.nairobiCountyId,
      status: 'PUBLISHED',
    });
    expect(published.status).toBe(200);

    const { profileId: personProfileId } = await setupPublishedOwner(app);

    const admin = app.client();
    await promote(admin, ADMIN_PHONE, 'ADMIN');

    const onPerson = await admin.post(`/api/v1/admin/profiles/${personProfileId}/verify-business`, {
      verified: true,
    });
    expect(onPerson.status).toBe(400);
    expect(errorCode(onPerson.body)).toBe('NOT_A_BUSINESS');

    const before = await app.client().get<{ verifiedBusiness: boolean }>('/api/v1/profiles/verified-tailors');
    expect(before.status).toBe(200);
    expect(before.body.verifiedBusiness).toBe(false);

    const verified = await admin.post<{ id: string; verifiedBusinessAt: string | null }>(
      `/api/v1/admin/profiles/${created.body.id}/verify-business`,
      { verified: true },
    );
    expect(verified.status).toBe(200);
    expect(verified.body.verifiedBusinessAt).toBeTruthy();

    const after = await app.client().get<{ verifiedBusiness: boolean }>('/api/v1/profiles/verified-tailors');
    expect(after.body.verifiedBusiness).toBe(true);
    const search = await app.client().get<{ items: { handle: string; verifiedBusiness: boolean }[] }>(
      '/api/v1/search?q=verified',
    );
    const card = search.body.items.find((item) => item.handle === 'verified-tailors');
    expect(card?.verifiedBusiness).toBe(true);

    // Verifying twice keeps the original timestamp.
    const again = await admin.post<{ verifiedBusinessAt: string | null }>(
      `/api/v1/admin/profiles/${created.body.id}/verify-business`,
      { verified: true },
    );
    expect(again.body.verifiedBusinessAt).toBe(verified.body.verifiedBusinessAt);

    const unverified = await admin.post<{ verifiedBusinessAt: string | null }>(
      `/api/v1/admin/profiles/${created.body.id}/verify-business`,
      { verified: false },
    );
    expect(unverified.status).toBe(200);
    expect(unverified.body.verifiedBusinessAt).toBeNull();
    const afterUnverify = await app.client().get<{ verifiedBusiness: boolean }>('/api/v1/profiles/verified-tailors');
    expect(afterUnverify.body.verifiedBusiness).toBe(false);

    const badBody = await admin.post(`/api/v1/admin/profiles/${created.body.id}/verify-business`, {
      verified: 'yes',
    });
    expect(badBody.status).toBe(400);
    expect(errorCode(badBody.body)).toBe('VALIDATION_ERROR');
  });
});

describe('append-only audit log', () => {
  it('lists audit entries newest-first with cursors and is protected from update/delete at the database level', async () => {
    const { reportId } = await createReport(app.client(), OWNER_HANDLE);
    const staff = app.client();
    await promote(staff, STAFF_PHONE, 'STAFF');
    await staff.post(`/api/v1/admin/reports/${reportId}/resolve`, { outcome: 'RESOLVED' });

    const first = await staff.get<Paginated<{ id: string; action: string; createdAt: string }>>(
      '/api/v1/admin/audit?limit=2',
    );
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    const ids = first.body.items.map((item) => item.id);
    expect(BigInt(ids[0] ?? '0') > BigInt(ids[1] ?? '0')).toBe(true);

    const second = await staff.get<Paginated<{ id: string }>>(
      `/api/v1/admin/audit?limit=2&cursor=${encodeURIComponent(first.body.nextCursor ?? '')}`,
    );
    expect(second.status).toBe(200);
    expect(second.body.items.every((item) => !ids.includes(item.id))).toBe(true);

    // The database trigger rejects tampering with audit rows even via raw SQL.
    await expect(app.prisma.$executeRawUnsafe('UPDATE audit_logs SET action = \'TAMPERED\'')).rejects.toThrow();
    await expect(app.prisma.$executeRawUnsafe('DELETE FROM audit_logs')).rejects.toThrow();
  });
});
